import { Request, Response } from "express";
import { PrecioRepository } from "./precio.repository.js";

const precioRepository = new PrecioRepository();

export const getPrecioActual = async (req: Request, res: Response) => {
    const rawId = req.params.idHamburguesa;
    if (!/^\d+$/.test(rawId)) {
        return res.status(400).json({ message: "ID de hamburguesa inválido" });
    }

    const idHamburguesa = Number.parseInt(rawId, 10);
    if (!Number.isSafeInteger(idHamburguesa) || idHamburguesa <= 0) {
        return res.status(400).json({ message: "ID de hamburguesa inválido" });
    }

    try {
        const precioActual = await precioRepository.getPrecioActual(idHamburguesa);
        if (precioActual !== null) {
            return res.json(precioActual);
        }
        return res.status(404).json({ message: "Precio no encontrado" });
    } catch (error) {
        console.error("Error al obtener precio actual:", error);
        return res.status(500).json({ message: "Error al obtener el precio" });
    }
};
