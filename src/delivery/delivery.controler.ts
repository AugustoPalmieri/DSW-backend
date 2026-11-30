import { Request, Response } from "express";
import { DeliveryRepository } from "../delivery/delivery.repository.js";
import { Delivery } from "../delivery/delivery.entity.js";

const repository = new DeliveryRepository();

async function findLatest(_req: Request, res: Response) {
    try {
        const delivery = await repository.findLatest();
        if (!delivery) {
            return res.status(404).send({ message: "No hay configuración de delivery." });
        }
        return res.json({ data: delivery });
    } catch (error) {
        console.error("Error al obtener delivery:", error);
        return res.status(500).send({ message: "Error al obtener la configuración de delivery." });
    }
}

async function add(req: Request, res: Response) {
    const rawPrecio = req.body?.precio;
    if (rawPrecio === undefined || rawPrecio === null || rawPrecio === "") {
        return res.status(400).send({ message: "El precio es obligatorio." });
    }

    const precio = Number(rawPrecio);
    if (!Number.isFinite(precio) || precio < 0) {
        return res.status(400).send({ message: "El precio debe ser un número mayor o igual a 0." });
    }

    try {
        const fechaActualizacion = new Date();
        const delivery = new Delivery(0, precio, fechaActualizacion);
        const result = await repository.add(delivery);
        return res.status(201).send({ message: "Delivery creado", data: result });
    } catch (error) {
        console.error("Error al guardar delivery:", error);
        return res.status(500).send({ message: "Error al actualizar el valor de delivery." });
    }
}

export { findLatest, add };
