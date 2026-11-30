import { Request, Response, NextFunction } from "express";
import { PedidoRepository } from "./pedido.repository.js";
import { Pedido } from "./pedido.entity.js";
import transporter from "../mailService.js";
import { ESTADOS_PEDIDO, ESTADOS_PEDIDO_VALIDOS, MODALIDADES_PEDIDO } from "./pedido.constants.js";

const repository = new PedidoRepository();

function parsePositiveIntId(rawId: string): number | null {
    if (!/^\d+$/.test(rawId)) return null;
    const id = Number.parseInt(rawId, 10);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function canAccessPedido(req: Request, idCliente: number): boolean {
    const user = (req as any).user;
    if (!user) return false;
    return user.rol === "admin" || Number(user.idCliente) === Number(idCliente);
}

function escapeHtml(value: unknown): string {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function validateHamburguesas(raw: unknown): { idHamburguesa: number; cantidad: number; nombre?: string }[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null;

    const validated: { idHamburguesa: number; cantidad: number; nombre?: string }[] = [];
    for (const item of raw) {
        const idHamburguesa = Number((item as any)?.idHamburguesa);
        const cantidad = Number((item as any)?.cantidad);
        if (!Number.isInteger(idHamburguesa) || idHamburguesa <= 0 || !Number.isInteger(cantidad) || cantidad <= 0) {
            return null;
        }
        validated.push({
            idHamburguesa,
            cantidad,
            nombre: typeof (item as any)?.nombre === "string" ? (item as any).nombre : undefined
        });
    }
    return validated;
}

function sanitizePedidoInput(req: Request, _res: Response, next: NextFunction) {
    req.body.sanitizedEnter = {
        modalidad: typeof req.body.modalidad === "string" ? req.body.modalidad.trim().toUpperCase() : undefined,
        estado: typeof req.body.estado === "string" ? req.body.estado.trim().toUpperCase() : undefined,
        idCliente: req.body.idCliente !== undefined ? Number(req.body.idCliente) : undefined,
        hamburguesas: req.body.hamburguesas
    };
    next();
}

async function findAll(_req: Request, res: Response) {
    try {
        const pedidos = await repository.findAll();
        return res.json({ data: pedidos });
    } catch (error) {
        console.error("Error al obtener pedidos:", error);
        return res.status(500).send({ message: "Error al obtener los pedidos" });
    }
}

async function findOne(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idPedido);
    if (!id) {
        return res.status(400).send({ message: "ID de pedido inválido" });
    }

    try {
        const pedido = await repository.findOne({ id: String(id) });
        if (!pedido) {
            return res.status(404).send({ message: "Pedido No Encontrado" });
        }

        if (!canAccessPedido(req, pedido.idCliente)) {
            return res.status(403).send({ message: "Acceso denegado" });
        }

        return res.json(pedido);
    } catch (error) {
        console.error("Error al obtener pedido:", error);
        return res.status(500).send({ message: "Error al obtener el pedido" });
    }
}

async function add(req: Request, res: Response) {
    const enter = req.body.sanitizedEnter || {};
    const user = (req as any).user;

    if (!Array.isArray(enter.hamburguesas) || enter.hamburguesas.length === 0) {
        return res.status(400).send({ message: "Debe incluir al menos una hamburguesa en el pedido" });
    }

    const hamburguesas = validateHamburguesas(enter.hamburguesas);
    if (!hamburguesas) {
        return res.status(400).send({ message: "Las hamburguesas y cantidades del pedido son inválidas" });
    }

    if (!enter.modalidad || !MODALIDADES_PEDIDO.includes(enter.modalidad)) {
        return res.status(400).send({ message: "La modalidad debe ser TAKEAWAY o DELIVERY" });
    }

    const idCliente = user?.rol === "admin"
        ? Number(enter.idCliente)
        : Number(user?.idCliente);

    if (!Number.isInteger(idCliente) || idCliente <= 0) {
        return res.status(400).send({ message: "ID de cliente inválido" });
    }

    const fechaPedido = new Date();
    const pedidoEnter = new Pedido(
        fechaPedido,
        enter.modalidad,
        0,
        ESTADOS_PEDIDO.EN_PROCESO,
        idCliente
    );
    pedidoEnter.hamburguesas = hamburguesas as any;

    try {
        const pedido = await repository.add(pedidoEnter);
        if (pedido) {
            await sendConfirmationEmail(pedido);
        }
        return res.status(201).send({ message: "PEDIDO CREADO", data: pedido });
    } catch (error: any) {
        console.error("Error creando pedido:", error);
        return res.status(400).send({ message: error?.message || "No se pudo crear el pedido" });
    }
}

async function update(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idPedido);
    if (!id) {
        return res.status(400).send({ message: "ID de pedido inválido" });
    }

    const enter = req.body.sanitizedEnter || {};
    const user = (req as any).user;

    if (!Array.isArray(enter.hamburguesas) || enter.hamburguesas.length === 0) {
        return res.status(400).send({ message: "Debe incluir al menos una hamburguesa en el pedido" });
    }

    const hamburguesas = validateHamburguesas(enter.hamburguesas);
    if (!hamburguesas) {
        return res.status(400).send({ message: "Las hamburguesas y cantidades del pedido son inválidas" });
    }

    if (!enter.modalidad || !MODALIDADES_PEDIDO.includes(enter.modalidad)) {
        return res.status(400).send({ message: "La modalidad debe ser TAKEAWAY o DELIVERY" });
    }

    try {
        const existing = await repository.findOne({ id: String(id) });
        if (!existing) {
            return res.status(404).send({ message: "Pedido No Encontrado" });
        }

        if (!canAccessPedido(req, existing.idCliente)) {
            return res.status(403).send({ message: "Acceso denegado" });
        }

        if (existing.estado === ESTADOS_PEDIDO.ENTREGADO) {
            return res.status(400).send({ message: "No se puede modificar un pedido que ya fue entregado" });
        }

        let nextEstado = existing.estado;
        if (user?.rol === "admin" && enter.estado) {
            if (!ESTADOS_PEDIDO_VALIDOS.includes(enter.estado)) {
                return res.status(400).send({ message: "Estado de pedido inválido" });
            }
            nextEstado = enter.estado;
        }

        const nextClienteId = user?.rol === "admin" && Number.isInteger(enter.idCliente) && enter.idCliente > 0
            ? enter.idCliente
            : existing.idCliente;

        const pedidoEnter = new Pedido(
            existing.fechaPedido,
            enter.modalidad,
            0,
            nextEstado,
            nextClienteId
        );
        pedidoEnter.idPedido = id;
        pedidoEnter.hamburguesas = hamburguesas as any;

        const pedido = await repository.update(String(id), pedidoEnter);
        if (!pedido) {
            return res.status(404).send({ message: "Pedido No Encontrado" });
        }

        await sendConfirmationEmail(pedido);
        return res.status(200).send({ message: "PEDIDO MODIFICADO CORRECTAMENTE", data: pedido });
    } catch (error: any) {
        console.error("Error actualizando pedido:", error);
        return res.status(400).send({ message: error?.message || "No se pudo modificar el pedido" });
    }
}

async function remove(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idPedido);
    if (!id) {
        return res.status(400).send({ message: "ID de pedido inválido" });
    }

    try {
        const pedido = await repository.findOne({ id: String(id) });
        if (!pedido) {
            return res.status(404).send({ message: "Pedido no encontrado" });
        }

        if (pedido.estado !== ESTADOS_PEDIDO.ENTREGADO) {
            return res.status(400).send({ message: "No se puede eliminar un pedido que no ha sido entregado" });
        }

        await repository.delete({ id: String(id) });
        return res.status(200).send({ message: "Pedido marcado como eliminado correctamente" });
    } catch (error) {
        console.error("Error al eliminar pedido:", error);
        return res.status(500).send({ message: "Error al eliminar el pedido" });
    }
}

async function updateEstado(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idPedido);
    if (!id) {
        return res.status(400).send({ message: "ID de pedido inválido" });
    }

    const rawEstado = req.body?.estado;
    if (!rawEstado || typeof rawEstado !== "string" || !rawEstado.trim()) {
        return res.status(400).send({ message: "El estado es obligatorio" });
    }

    const estado = rawEstado.trim().toUpperCase();
    if (!ESTADOS_PEDIDO_VALIDOS.includes(estado)) {
        return res.status(400).send({ message: "Estado de pedido inválido" });
    }

    try {
        const pedido = await repository.findOne({ id: String(id) });
        if (!pedido) {
            return res.status(404).send({ message: "Pedido no encontrado" });
        }

        if (pedido.estado === ESTADOS_PEDIDO.ENTREGADO && estado !== ESTADOS_PEDIDO.ENTREGADO) {
            return res.status(400).send({ message: "No se puede cambiar el estado de un pedido entregado" });
        }

        const updatedPedido = await repository.updateEstado(String(id), estado);
        return res.status(200).send({ message: "Estado del pedido actualizado correctamente", data: updatedPedido });
    } catch (error) {
        console.error("Error al actualizar estado:", error);
        return res.status(500).send({ message: "Error al actualizar el estado del pedido" });
    }
}

async function sendConfirmationEmail(pedido: Pedido) {
    try {
        const cliente = await repository.getClienteById(pedido.idCliente);
        if (!cliente || !cliente.email) {
            return;
        }

        const items = (pedido.hamburguesas || []) as { nombre: string; cantidad: number; precioUnitario?: number }[];
        const subtotal = items.reduce((acc, h) => acc + Number(h.precioUnitario ?? 0) * h.cantidad, 0);
        const total = Number(pedido.montoTotal ?? subtotal);
        const precioDelivery = Math.max(0, Number((total - subtotal).toFixed(2)));

        const itemsHtml = items
            .map((h) => `<li>${escapeHtml(h.nombre)} x ${h.cantidad} - $${(Number(h.precioUnitario ?? 0) * h.cantidad).toFixed(2)}</li>`)
            .join("");

        const mailOptions = {
            from: process.env.EMAIL_USER || "hamburgueseriautn@gmail.com",
            to: cliente.email,
            subject: `Confirmación de Pedido - #${pedido.idPedido}`,
            html: `
                <h1 style="color: #333; font-family: Arial, sans-serif;">Confirmación de Pedido</h1>
                <p>Hola <strong>${escapeHtml(cliente.nombre)}</strong>,</p>
                <p>Tu pedido ha sido confirmado. Aquí están los detalles:</p>
                <table style="width: 100%; border-collapse: collapse; font-family: Arial, sans-serif;">
                    <tr>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Modalidad</th>
                        <td style="border: 1px solid #ddd; padding: 8px;">${escapeHtml(pedido.modalidad)}</td>
                    </tr>
                    <tr>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Estado</th>
                        <td style="border: 1px solid #ddd; padding: 8px;">${escapeHtml(pedido.estado)}</td>
                    </tr>
                    <tr>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Hamburguesas</th>
                        <td style="border: 1px solid #ddd; padding: 8px;"><ul>${itemsHtml}</ul></td>
                    </tr>
                    <tr>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Subtotal</th>
                        <td style="border: 1px solid #ddd; padding: 8px;">$${subtotal.toFixed(2)}</td>
                    </tr>
                    ${precioDelivery > 0 ? `
                    <tr>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Delivery</th>
                        <td style="border: 1px solid #ddd; padding: 8px;">$${precioDelivery.toFixed(2)}</td>
                    </tr>` : ""}
                    <tr>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left;">Total</th>
                        <td style="border: 1px solid #ddd; padding: 8px; font-weight: bold;">$${total.toFixed(2)}</td>
                    </tr>
                </table>
                <p style="margin-top: 20px; font-size: 16px;">Gracias por tu compra. Dirección: Zeballos 1341.</p>
            `
        };

        await transporter.sendMail(mailOptions);
    } catch (error) {
        console.error("Error al enviar correo de confirmación:", error);
    }
}

export { sanitizePedidoInput, findAll, findOne, add, update, remove, updateEstado };
