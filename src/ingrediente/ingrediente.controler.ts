import { Request, Response, NextFunction } from "express";
import { IngredienteRepository, IngredienteUpdateInput } from "./ingrediente.repository.js";
import { Ingrediente } from "./ingrediente.entity.js";

const repository = new IngredienteRepository();

function parsePositiveIntId(rawId: string): number | null {
    if (!/^\d+$/.test(rawId)) return null;
    const id = Number.parseInt(rawId, 10);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseNonNegativeInt(value: unknown): number | null {
    if (value === undefined || value === null || value === "") return null;
    const num = Number(value);
    if (!Number.isInteger(num) || num < 0) return null;
    return num;
}

function sanitizeIngredienteInput(req: Request, _res: Response, next: NextFunction) {
    const sanitized: Record<string, any> = {};
    if (req.body.descripcion !== undefined) {
        sanitized.descripcion = typeof req.body.descripcion === "string"
            ? req.body.descripcion.trim()
            : req.body.descripcion;
    }
    if (req.body.stock !== undefined) {
        sanitized.stock = req.body.stock;
    }
    req.body.sanitizedEnter = sanitized;
    next();
}

async function findAll(_req: Request, res: Response) {
    try {
        const ingredientes = await repository.findAll();
        return res.json({ data: ingredientes });
    } catch (error) {
        console.error("Error al obtener ingredientes:", error);
        return res.status(500).json({ message: "Error interno del servidor" });
    }
}

async function findOne(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.codIngrediente);
    if (!id) {
        return res.status(400).json({ message: "Código de ingrediente inválido" });
    }

    try {
        const ingrediente = await repository.findOne({ id: String(id) });
        if (!ingrediente) {
            return res.status(404).send({ message: "ingrediente Not Found" });
        }
        return res.json(ingrediente);
    } catch (error) {
        console.error("Error al obtener ingrediente:", error);
        return res.status(500).json({ message: "Error interno del servidor" });
    }
}

async function add(req: Request, res: Response) {
    const enter = req.body.sanitizedEnter || {};
    const descripcion = typeof enter.descripcion === "string" ? enter.descripcion.trim() : "";
    const stock = parseNonNegativeInt(enter.stock);

    if (!descripcion) {
        return res.status(400).send({ message: "La descripción es obligatoria" });
    }

    if (stock === null) {
        return res.status(400).send({ message: "El stock debe ser un número entero mayor o igual a 0" });
    }

    try {
        const existente = await repository.findByDescripcion(descripcion);
        if (existente) {
            return res.status(400).send({ message: "Ya existe un ingrediente con ese nombre." });
        }

        const ingredienteEnter = new Ingrediente(descripcion, stock);
        const ingrediente = await repository.add(ingredienteEnter);
        return res.status(201).send({ message: "INGREDIENTE CREADA", data: ingrediente });
    } catch (error) {
        console.error("Error al crear ingrediente:", error);
        return res.status(500).send({ message: "Error al crear el ingrediente" });
    }
}

async function update(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.codIngrediente);
    if (!id) {
        return res.status(400).json({ message: "Código de ingrediente inválido" });
    }

    const enter = req.body.sanitizedEnter || {};
    const updatePayload: IngredienteUpdateInput = {};

    if (enter.descripcion !== undefined) {
        const descripcion = typeof enter.descripcion === "string" ? enter.descripcion.trim() : "";
        if (!descripcion) {
            return res.status(400).send({ message: "La descripción no puede estar vacía" });
        }
        updatePayload.descripcion = descripcion;
    }

    if (enter.stock !== undefined) {
        const stock = parseNonNegativeInt(enter.stock);
        if (stock === null) {
            return res.status(400).send({ message: "El stock debe ser un número entero mayor o igual a 0" });
        }
        updatePayload.stock = stock;
    }

    try {
        if (updatePayload.descripcion) {
            const duplicado = await repository.findByDescripcion(updatePayload.descripcion, id);
            if (duplicado) {
                return res.status(400).send({ message: "Ya existe un ingrediente con ese nombre." });
            }
        }

        const ingrediente = await repository.update(String(id), updatePayload);
        if (!ingrediente) {
            return res.status(404).send({ message: "ingrediente Not Found" });
        }
        return res.status(200).send({ message: "INGREDIENTE MODIFICADO CORRECTAMENTE", data: ingrediente });
    } catch (error) {
        console.error("Error al modificar ingrediente:", error);
        return res.status(500).send({ message: "Error al modificar el ingrediente" });
    }
}

async function remove(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.codIngrediente);
    if (!id) {
        return res.status(400).json({ message: "Código de ingrediente inválido" });
    }

    try {
        const ingrediente = await repository.delete({ id: String(id) });
        if (!ingrediente) {
            return res.status(404).send({ message: "Ingrediente no encontrado" });
        }

        return res.status(200).send({ message: "INGREDIENTE ELIMINADO CORRECTAMENTE" });
    } catch (error) {
        console.error("Error al eliminar ingrediente:", error);
        return res.status(500).send({ message: "Error al eliminar el ingrediente" });
    }
}

export { sanitizeIngredienteInput, findAll, findOne, add, update, remove };
