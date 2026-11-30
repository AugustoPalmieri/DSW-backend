import { Repository } from "../shared/repository.js";
import { Pedido } from "./pedido.entity.js";
import { pool } from "../shared/db/conn.mysql.js";
import { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { ESTADOS_PEDIDO } from "./pedido.constants.js";

export interface PedidoItemInput {
    idHamburguesa: number;
    cantidad: number;
    nombre?: string;
    precioUnitario?: number;
}

export class PedidoRepository implements Repository<Pedido> {
    private consolidateItems(items: PedidoItemInput[]): PedidoItemInput[] {
        const map = new Map<number, number>();
        for (const item of items) {
            const id = Number(item.idHamburguesa);
            const cant = Number(item.cantidad);
            map.set(id, (map.get(id) ?? 0) + cant);
        }
        return Array.from(map.entries()).map(([idHamburguesa, cantidad]) => ({
            idHamburguesa,
            cantidad
        }));
    }

    private async loadItemsByPedidoIds(pedidoIds: number[]): Promise<Map<number, any[]>> {
        const result = new Map<number, any[]>();
        if (pedidoIds.length === 0) return result;

        const [rows] = await pool.query<RowDataPacket[]>(`
            SELECT hp.idPedido, hp.idHamburguesa, h.nombre, hp.cantidad, hp.precioUnitario
            FROM hamburguesas_pedidos hp
            JOIN hamburguesas h ON h.idHamburguesa = hp.idHamburguesa
            WHERE hp.idPedido IN (?)
            ORDER BY hp.idPedido, hp.idHamburguesa
        `, [pedidoIds]);

        for (const row of rows) {
            const pid = Number(row.idPedido);
            if (!result.has(pid)) result.set(pid, []);
            result.get(pid)!.push({
                idHamburguesa: Number(row.idHamburguesa),
                nombre: String(row.nombre ?? ""),
                cantidad: Number(row.cantidad),
                ...(row.precioUnitario !== null && row.precioUnitario !== undefined
                    ? { precioUnitario: Number(row.precioUnitario) }
                    : {})
            });
        }
        return result;
    }

    private mapPedidoRow(row: RowDataPacket, hamburguesas: any[]): Pedido {
        return {
            idPedido: Number(row.idPedido),
            fechaPedido: row.fechaPedido,
            modalidad: String(row.modalidad ?? ""),
            montoTotal: Number(row.montoTotal ?? 0),
            estado: String(row.estado ?? ""),
            idCliente: Number(row.idCliente),
            hamburguesas
        } as Pedido;
    }

    public async findAll(): Promise<Pedido[] | undefined> {
        const [pedidos] = await pool.query<RowDataPacket[]>(`
            SELECT idPedido, fechaPedido, modalidad, montoTotal, estado, idCliente
            FROM pedidos
            WHERE eliminado = FALSE
            ORDER BY idPedido DESC
        `);

        const ids = pedidos.map((row) => Number(row.idPedido));
        const itemsMap = await this.loadItemsByPedidoIds(ids);

        return pedidos.map((row) =>
            this.mapPedidoRow(row, itemsMap.get(Number(row.idPedido)) ?? [])
        );
    }

    public async findOne(item: { id: string }): Promise<Pedido | undefined> {
        const id = Number.parseInt(item.id, 10);
        if (isNaN(id) || id <= 0) return undefined;

        const [pedidos] = await pool.query<RowDataPacket[]>(`
            SELECT idPedido, fechaPedido, modalidad, montoTotal, estado, idCliente
            FROM pedidos
            WHERE idPedido = ? AND eliminado = FALSE
            LIMIT 1
        `, [id]);

        if (pedidos.length === 0) return undefined;

        const itemsMap = await this.loadItemsByPedidoIds([id]);
        return this.mapPedidoRow(pedidos[0], itemsMap.get(id) ?? []);
    }

    private async calculateIngredientDemand(
        connection: PoolConnection,
        items: PedidoItemInput[]
    ): Promise<Map<number, number>> {
        const demand = new Map<number, number>();
        if (items.length === 0) return demand;

        const burgerIds = items.map((i) => i.idHamburguesa);
        const [rows] = await connection.query<RowDataPacket[]>(`
            SELECT ih.idHamburguesa, ih.codIngrediente, ih.cantidad
            FROM ingredientes_hamburguesa ih
            JOIN ingredientes i ON i.codIngrediente = ih.codIngrediente
            WHERE ih.idHamburguesa IN (?) AND i.activo = TRUE
        `, [burgerIds]);

        const qtyByBurger = new Map<number, number>(
            items.map((i) => [i.idHamburguesa, i.cantidad])
        );

        for (const row of rows) {
            const cod = Number(row.codIngrediente);
            const perBurger = Number(row.cantidad);
            const burgerQty = qtyByBurger.get(Number(row.idHamburguesa)) ?? 0;
            if (burgerQty > 0) {
                demand.set(cod, (demand.get(cod) ?? 0) + perBurger * burgerQty);
            }
        }

        return demand;
    }

    private async applyStockDelta(
        connection: PoolConnection,
        deltaByIngrediente: Map<number, number>
    ): Promise<void> {
        const affectedCodes = Array.from(deltaByIngrediente.entries())
            .filter(([, delta]) => delta !== 0)
            .map(([cod]) => cod)
            .sort((a, b) => a - b);

        if (affectedCodes.length === 0) return;

        const [lockedRows] = await connection.query<RowDataPacket[]>(`
            SELECT codIngrediente, descripcion, stock
            FROM ingredientes
            WHERE codIngrediente IN (?) AND activo = TRUE
            ORDER BY codIngrediente
            FOR UPDATE
        `, [affectedCodes]);

        const lockedMap = new Map<number, { descripcion: string; stock: number }>(
            lockedRows.map((row) => [
                Number(row.codIngrediente),
                { descripcion: String(row.descripcion ?? ""), stock: Number(row.stock ?? 0) }
            ])
        );

        const faltantes: string[] = [];
        for (const cod of affectedCodes) {
            const delta = deltaByIngrediente.get(cod) ?? 0;
            if (delta > 0) {
                const info = lockedMap.get(cod);
                if (!info) {
                    faltantes.push(`Ingrediente #${cod} no disponible`);
                } else if (info.stock < delta) {
                    faltantes.push(`${info.descripcion} (necesario: ${delta}, disponible: ${info.stock})`);
                }
            }
        }

        if (faltantes.length > 0) {
            throw new Error(`Stock insuficiente para: ${faltantes.join(", ")}`);
        }

        for (const cod of affectedCodes) {
            const delta = deltaByIngrediente.get(cod) ?? 0;
            if (delta > 0) {
                const [upd] = await connection.query<ResultSetHeader>(
                    "UPDATE ingredientes SET stock = stock - ? WHERE codIngrediente = ? AND stock >= ?",
                    [delta, cod, delta]
                );
                if (upd.affectedRows === 0) {
                    throw new Error("Stock insuficiente al confirmar el pedido");
                }
            } else if (delta < 0) {
                await connection.query(
                    "UPDATE ingredientes SET stock = stock + ? WHERE codIngrediente = ?",
                    [Math.abs(delta), cod]
                );
            }
        }
    }

    private async resolveValidatedItemsAndTotal(
        connection: PoolConnection,
        items: PedidoItemInput[],
        modalidad: string
    ): Promise<{
        itemsWithPrice: { idHamburguesa: number; nombre: string; cantidad: number; precioUnitario: number }[];
        montoTotal: number;
    }> {
        const consolidated = this.consolidateItems(items);
        const burgerIds = consolidated.map((i) => i.idHamburguesa);

        const [burgerRows] = await connection.query<RowDataPacket[]>(
            "SELECT idHamburguesa, nombre FROM hamburguesas WHERE idHamburguesa IN (?) AND activa = TRUE",
            [burgerIds]
        );

        const burgerMap = new Map<number, string>(
            burgerRows.map((row) => [Number(row.idHamburguesa), String(row.nombre ?? "")])
        );

        let subtotal = 0;
        const itemsWithPrice: { idHamburguesa: number; nombre: string; cantidad: number; precioUnitario: number }[] = [];

        for (const item of consolidated) {
            const nombre = burgerMap.get(item.idHamburguesa);
            if (!nombre) {
                throw new Error(`La hamburguesa #${item.idHamburguesa} no existe o no está disponible`);
            }

            const [priceRows] = await connection.query<RowDataPacket[]>(
                `SELECT precio FROM precios
                 WHERE idHamburguesa = ? AND fechaVigencia <= CURDATE()
                 ORDER BY fechaVigencia DESC LIMIT 1`,
                [item.idHamburguesa]
            );

            if (priceRows.length === 0 || priceRows[0].precio === null) {
                throw new Error(`La hamburguesa "${nombre}" no tiene precio vigente`);
            }

            const precioUnitario = Number(priceRows[0].precio);
            subtotal += precioUnitario * item.cantidad;
            itemsWithPrice.push({
                idHamburguesa: item.idHamburguesa,
                nombre,
                cantidad: item.cantidad,
                precioUnitario
            });
        }

        let costoDelivery = 0;
        if (modalidad.toUpperCase() === "DELIVERY") {
            const [deliveryRows] = await connection.query<RowDataPacket[]>(
                "SELECT precio FROM delivery ORDER BY fechaActualizacion DESC, idDelivery DESC LIMIT 1"
            );
            if (deliveryRows.length > 0 && deliveryRows[0].precio !== null) {
                costoDelivery = Number(deliveryRows[0].precio);
            }
        }

        return {
            itemsWithPrice,
            montoTotal: Number((subtotal + costoDelivery).toFixed(2))
        };
    }

    public async add(pedidoInput: Pedido): Promise<Pedido | undefined> {
        const rawItems = pedidoInput.hamburguesas || [];
        if (rawItems.length === 0) {
            throw new Error("Debe incluir al menos una hamburguesa en el pedido");
        }

        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [clientes] = await connection.query<RowDataPacket[]>(
                "SELECT idCliente FROM clientes WHERE idCliente = ? AND activo = TRUE LIMIT 1",
                [pedidoInput.idCliente]
            );
            if (clientes.length === 0) {
                throw new Error("El cliente no existe o no está activo");
            }

            const { itemsWithPrice, montoTotal } = await this.resolveValidatedItemsAndTotal(
                connection,
                rawItems,
                pedidoInput.modalidad
            );

            const demand = await this.calculateIngredientDemand(connection, itemsWithPrice);
            await this.applyStockDelta(connection, demand);

            const fechaPedido = pedidoInput.fechaPedido || new Date();
            const pedidoRow = {
                fechaPedido,
                modalidad: pedidoInput.modalidad,
                montoTotal,
                estado: pedidoInput.estado,
                idCliente: pedidoInput.idCliente
            };

            const [result] = await connection.query<ResultSetHeader>("INSERT INTO pedidos SET ?", [pedidoRow]);
            const idPedido = result.insertId;

            const hamburguesaPedidos = itemsWithPrice.map((h) => [
                idPedido,
                h.idHamburguesa,
                h.cantidad,
                h.precioUnitario
            ]);
            await connection.query(
                "INSERT INTO hamburguesas_pedidos (idPedido, idHamburguesa, cantidad, precioUnitario) VALUES ?",
                [hamburguesaPedidos]
            );

            await connection.commit();

            return {
                idPedido,
                fechaPedido,
                modalidad: pedidoInput.modalidad,
                montoTotal,
                estado: pedidoInput.estado,
                idCliente: pedidoInput.idCliente,
                hamburguesas: itemsWithPrice
            } as Pedido;
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async update(id: string, pedidoInput: Pedido): Promise<Pedido | undefined> {
        const pedidoId = Number.parseInt(id, 10);
        if (isNaN(pedidoId) || pedidoId <= 0) {
            throw new Error("ID del pedido no es válido");
        }

        const rawItems = pedidoInput.hamburguesas || [];
        if (rawItems.length === 0) {
            throw new Error("No se pueden actualizar pedidos sin hamburguesas");
        }

        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [existingRows] = await connection.query<RowDataPacket[]>(
                "SELECT idPedido, estado, idCliente, modalidad FROM pedidos WHERE idPedido = ? AND eliminado = FALSE LIMIT 1 FOR UPDATE",
                [pedidoId]
            );
            if (existingRows.length === 0) {
                await connection.rollback();
                return undefined;
            }

            if (existingRows[0].estado === ESTADOS_PEDIDO.ENTREGADO) {
                throw new Error("No se puede modificar un pedido que ya fue entregado");
            }

            const [oldItemsRows] = await connection.query<RowDataPacket[]>(
                "SELECT idHamburguesa, cantidad FROM hamburguesas_pedidos WHERE idPedido = ?",
                [pedidoId]
            );
            const oldItems: PedidoItemInput[] = oldItemsRows.map((r) => ({
                idHamburguesa: Number(r.idHamburguesa),
                cantidad: Number(r.cantidad)
            }));

            const { itemsWithPrice, montoTotal } = await this.resolveValidatedItemsAndTotal(
                connection,
                rawItems,
                pedidoInput.modalidad
            );

            const oldDemand = await this.calculateIngredientDemand(connection, oldItems);
            const newDemand = await this.calculateIngredientDemand(connection, itemsWithPrice);
            const deltaDemand = new Map<number, number>();

            const allIngredientCodes = new Set<number>([...oldDemand.keys(), ...newDemand.keys()]);
            for (const cod of allIngredientCodes) {
                const delta = (newDemand.get(cod) ?? 0) - (oldDemand.get(cod) ?? 0);
                if (delta !== 0) {
                    deltaDemand.set(cod, delta);
                }
            }

            await this.applyStockDelta(connection, deltaDemand);

            const pedidoRow = {
                modalidad: pedidoInput.modalidad,
                montoTotal,
                estado: pedidoInput.estado || existingRows[0].estado,
                idCliente: pedidoInput.idCliente || Number(existingRows[0].idCliente)
            };

            await connection.query(
                "UPDATE pedidos SET ? WHERE idPedido = ? AND eliminado = FALSE",
                [pedidoRow, pedidoId]
            );

            await connection.query("DELETE FROM hamburguesas_pedidos WHERE idPedido = ?", [pedidoId]);

            const hamburguesaPedidos = itemsWithPrice.map((h) => [
                pedidoId,
                h.idHamburguesa,
                h.cantidad,
                h.precioUnitario
            ]);
            await connection.query(
                "INSERT INTO hamburguesas_pedidos (idPedido, idHamburguesa, cantidad, precioUnitario) VALUES ?",
                [hamburguesaPedidos]
            );

            await connection.commit();
            return await this.findOne({ id: String(pedidoId) });
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async delete(item: { id: string }): Promise<Pedido | undefined> {
        const pedidoToDelete = await this.findOne(item);
        if (!pedidoToDelete) return undefined;

        const pedidoId = Number.parseInt(item.id, 10);
        await pool.query(
            "UPDATE pedidos SET eliminado = TRUE WHERE idPedido = ? AND eliminado = FALSE",
            [pedidoId]
        );
        return pedidoToDelete;
    }

    public async updateEstado(idPedido: string, estado: string) {
        const id = Number.parseInt(idPedido, 10);
        const [result] = await pool.query<ResultSetHeader>(
            "UPDATE pedidos SET estado = ? WHERE idPedido = ? AND eliminado = FALSE",
            [estado, id]
        );
        if (result.affectedRows === 0) {
            return undefined;
        }
        return { idPedido: id, estado };
    }

    public async getClienteById(idCliente: number): Promise<{ idCliente: number; nombre: string; apellido: string; email?: string } | undefined> {
        const [clientes] = await pool.query<RowDataPacket[]>(
            "SELECT idCliente, nombre, apellido, email FROM clientes WHERE idCliente = ? LIMIT 1",
            [idCliente]
        );
        if (clientes.length === 0) return undefined;
        return {
            idCliente: Number(clientes[0].idCliente),
            nombre: String(clientes[0].nombre ?? ""),
            apellido: String(clientes[0].apellido ?? ""),
            email: clientes[0].email ?? undefined
        };
    }
}
