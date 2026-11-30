import { Repository } from "../shared/repository.js";
import { Hamburguesa } from "./hamburguesa.entity.js";
import { pool } from "../shared/db/conn.mysql.js";
import { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { PrecioRepository } from "../precio/precio.repository.js";

const precioRepository = new PrecioRepository();

export interface IngredienteRecetaInput {
    codIngrediente: number;
    cantidad: number;
}

export interface HamburguesaUpdateInput {
    nombre?: string;
    descripcion?: string;
    imagen?: string;
    precio?: number;
    ingredientes?: IngredienteRecetaInput[];
}

export class HamburguesaRepository implements Repository<Hamburguesa> {
    public async findAll(): Promise<Hamburguesa[] | undefined> {
        const [hamburguesas] = await pool.query<RowDataPacket[]>(
            "SELECT idHamburguesa, nombre, descripcion, imagen FROM hamburguesas WHERE activa = TRUE"
        );
        return hamburguesas.map((row) => ({
            idHamburguesa: Number(row.idHamburguesa),
            nombre: String(row.nombre ?? ""),
            descripcion: String(row.descripcion ?? ""),
            imagen: row.imagen ?? undefined
        }));
    }

    public async findOne(item: { id: string }): Promise<Hamburguesa | undefined> {
        const id = Number.parseInt(item.id, 10);
        if (isNaN(id) || id <= 0) return undefined;

        const [hamburguesas] = await pool.query<RowDataPacket[]>(
            "SELECT idHamburguesa, nombre, descripcion, imagen FROM hamburguesas WHERE idHamburguesa = ? AND activa = TRUE LIMIT 1",
            [id]
        );
        if (hamburguesas.length === 0) return undefined;

        const row = hamburguesas[0];
        const precio = await precioRepository.getPrecioActual(id);

        return {
            idHamburguesa: Number(row.idHamburguesa),
            nombre: String(row.nombre ?? ""),
            descripcion: String(row.descripcion ?? ""),
            imagen: row.imagen ?? undefined,
            ...(precio !== null ? { precio } : {})
        };
    }

    public async add(hamburguesaInput: Hamburguesa & { ingredientes?: IngredienteRecetaInput[] }): Promise<Hamburguesa | undefined> {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const hamburguesaRow: Record<string, any> = {
                nombre: hamburguesaInput.nombre,
                descripcion: hamburguesaInput.descripcion
            };
            if (hamburguesaInput.imagen !== undefined) {
                hamburguesaRow.imagen = hamburguesaInput.imagen;
            }

            const [result] = await connection.query<ResultSetHeader>(
                "INSERT INTO hamburguesas SET ?",
                [hamburguesaRow]
            );
            const newId = result.insertId;

            if (hamburguesaInput.precio !== undefined) {
                await connection.query(
                    `INSERT INTO precios (idHamburguesa, fechaVigencia, precio)
                     VALUES (?, CURDATE(), ?)
                     ON DUPLICATE KEY UPDATE precio = VALUES(precio)`,
                    [newId, Number(hamburguesaInput.precio)]
                );
            }

            if (hamburguesaInput.ingredientes && hamburguesaInput.ingredientes.length > 0) {
                await this.replaceIngredientes(connection, newId, hamburguesaInput.ingredientes);
            }

            await connection.commit();
            return await this.findOne({ id: String(newId) });
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async update(id: string, hamburguesaInput: HamburguesaUpdateInput): Promise<Hamburguesa | undefined> {
        const hamburguesaId = Number.parseInt(id, 10);
        if (isNaN(hamburguesaId) || hamburguesaId <= 0) return undefined;

        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [existing] = await connection.query<RowDataPacket[]>(
                "SELECT idHamburguesa FROM hamburguesas WHERE idHamburguesa = ? AND activa = TRUE LIMIT 1",
                [hamburguesaId]
            );
            if (existing.length === 0) {
                await connection.rollback();
                return undefined;
            }

            const updateFields: Record<string, any> = {};
            if (hamburguesaInput.nombre !== undefined) updateFields.nombre = hamburguesaInput.nombre;
            if (hamburguesaInput.descripcion !== undefined) updateFields.descripcion = hamburguesaInput.descripcion;
            if (hamburguesaInput.imagen !== undefined) updateFields.imagen = hamburguesaInput.imagen;

            if (Object.keys(updateFields).length > 0) {
                await connection.query(
                    "UPDATE hamburguesas SET ? WHERE idHamburguesa = ? AND activa = TRUE",
                    [updateFields, hamburguesaId]
                );
            }

            if (hamburguesaInput.precio !== undefined) {
                await connection.query(
                    `INSERT INTO precios (idHamburguesa, fechaVigencia, precio)
                     VALUES (?, CURDATE(), ?)
                     ON DUPLICATE KEY UPDATE precio = VALUES(precio)`,
                    [hamburguesaId, Number(hamburguesaInput.precio)]
                );
            }

            if (hamburguesaInput.ingredientes !== undefined) {
                await this.replaceIngredientes(connection, hamburguesaId, hamburguesaInput.ingredientes);
            }

            await connection.commit();
            return await this.findOne({ id: String(hamburguesaId) });
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }

    public async delete(item: { id: string }): Promise<Hamburguesa | undefined> {
        const hamburguesaToDelete = await this.findOne(item);
        if (!hamburguesaToDelete) return undefined;

        const hamburguesaId = Number.parseInt(item.id, 10);
        await pool.query(
            "UPDATE hamburguesas SET activa = FALSE WHERE idHamburguesa = ? AND activa = TRUE",
            [hamburguesaId]
        );
        return hamburguesaToDelete;
    }

    public async getPrecioById(idHamburguesa: number): Promise<number | undefined> {
        const precio = await precioRepository.getPrecioActual(idHamburguesa);
        return precio !== null ? precio : undefined;
    }

    public async getIngredientes(idHamburguesa: number): Promise<any[]> {
        const [rows] = await pool.query<RowDataPacket[]>(`
            SELECT ih.codIngrediente, i.descripcion, ih.cantidad, i.stock
            FROM ingredientes_hamburguesa ih
            JOIN ingredientes i ON ih.codIngrediente = i.codIngrediente
            WHERE ih.idHamburguesa = ? AND i.activo = TRUE
        `, [idHamburguesa]);
        return rows.map((row) => ({
            codIngrediente: Number(row.codIngrediente),
            descripcion: String(row.descripcion ?? ""),
            cantidad: Number(row.cantidad),
            stock: Number(row.stock ?? 0)
        }));
    }

    private async replaceIngredientes(
        connection: PoolConnection,
        idHamburguesa: number,
        ingredientes: IngredienteRecetaInput[]
    ): Promise<void> {
        await connection.query("DELETE FROM ingredientes_hamburguesa WHERE idHamburguesa = ?", [idHamburguesa]);

        if (ingredientes.length > 0) {
            const values = ingredientes.map((i) => [idHamburguesa, i.codIngrediente, i.cantidad]);
            await connection.query(
                "INSERT INTO ingredientes_hamburguesa (idHamburguesa, codIngrediente, cantidad) VALUES ?",
                [values]
            );
        }
    }

    public async validarStock(hamburguesas: { idHamburguesa: number; cantidad: number }[]): Promise<{ valido: boolean; faltantes: string[] }> {
        const faltantes: string[] = [];

        for (const h of hamburguesas) {
            const [ingredientes] = await pool.query<RowDataPacket[]>(`
                SELECT ih.codIngrediente, i.descripcion, ih.cantidad as cantPorHamburguesa, i.stock
                FROM ingredientes_hamburguesa ih
                JOIN ingredientes i ON ih.codIngrediente = i.codIngrediente
                WHERE ih.idHamburguesa = ? AND i.activo = TRUE
            `, [h.idHamburguesa]);

            for (const ing of ingredientes) {
                const stockNecesario = Number(ing.cantPorHamburguesa) * h.cantidad;
                if (Number(ing.stock) < stockNecesario) {
                    faltantes.push(`${ing.descripcion} (necesario: ${stockNecesario}, disponible: ${ing.stock})`);
                }
            }
        }

        return { valido: faltantes.length === 0, faltantes };
    }

    public async descontarStock(hamburguesas: { idHamburguesa: number; cantidad: number }[]): Promise<void> {
        for (const h of hamburguesas) {
            const [ingredientes] = await pool.query<RowDataPacket[]>(`
                SELECT ih.codIngrediente, ih.cantidad as cantPorHamburguesa
                FROM ingredientes_hamburguesa ih
                WHERE ih.idHamburguesa = ?
            `, [h.idHamburguesa]);

            for (const ing of ingredientes) {
                const cantidadADescontar = Number(ing.cantPorHamburguesa) * h.cantidad;
                await pool.query(
                    "UPDATE ingredientes SET stock = stock - ? WHERE codIngrediente = ?",
                    [cantidadADescontar, ing.codIngrediente]
                );
            }
        }
    }
}
