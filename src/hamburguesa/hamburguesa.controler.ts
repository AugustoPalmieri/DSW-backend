import fs from "fs";
import path from "path";
import crypto from "crypto";
import { Request, Response, NextFunction } from "express";
import multer from "multer";
import { HamburguesaRepository, IngredienteRecetaInput } from "./hamburguesa.repository.js";
import { Hamburguesa } from "./hamburguesa.entity.js";
import { uploadsDir } from "../shared/uploadsPath.js";

const repository = new HamburguesaRepository();

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
        }
        cb(null, uploadsDir);
    },
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : ".jpg";
        cb(null, `${crypto.randomUUID()}${safeExt}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: MAX_IMAGE_SIZE },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (!ALLOWED_MIME_TYPES.has(file.mimetype) || !ALLOWED_EXTENSIONS.has(ext)) {
            return cb(new Error("INVALID_IMAGE_TYPE"));
        }
        cb(null, true);
    }
});

function handleImageUpload(req: Request, res: Response, next: NextFunction) {
    upload.single("imagen")(req, res, (err: any) => {
        if (!err) return next();

        if (err instanceof multer.MulterError) {
            if (err.code === "LIMIT_FILE_SIZE") {
                return res.status(400).json({ message: "La imagen supera el tamaño máximo permitido de 5 MB" });
            }
            return res.status(400).json({ message: "Error al procesar la imagen" });
        }

        if (err.message === "INVALID_IMAGE_TYPE") {
            return res.status(400).json({ message: "Formato de imagen inválido. Solo se permiten JPG, PNG o WEBP" });
        }

        return res.status(400).json({ message: "No se pudo subir la imagen" });
    });
}

function parsePositiveIntId(rawId: string): number | null {
    if (!/^\d+$/.test(rawId)) return null;
    const id = Number.parseInt(rawId, 10);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseIngredientes(raw: unknown): IngredienteRecetaInput[] | undefined | null {
    if (raw === undefined || raw === null || raw === "") return undefined;

    let parsed: unknown = raw;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
    }

    if (!Array.isArray(parsed)) return null;

    const consolidated = new Map<number, number>();
    for (const item of parsed) {
        const cod = Number((item as any)?.codIngrediente);
        const cant = Number((item as any)?.cantidad);
        if (!Number.isInteger(cod) || cod <= 0 || !Number.isInteger(cant) || cant <= 0) {
            return null;
        }
        consolidated.set(cod, (consolidated.get(cod) ?? 0) + cant);
    }

    return Array.from(consolidated.entries()).map(([codIngrediente, cantidad]) => ({
        codIngrediente,
        cantidad
    }));
}

function sanitizeHamburguesaInput(req: Request, res: Response, next: NextFunction) {
    const sanitized: Record<string, any> = {};

    if (req.body.nombre !== undefined) {
        sanitized.nombre = typeof req.body.nombre === "string" ? req.body.nombre.trim() : req.body.nombre;
    }
    if (req.body.descripcion !== undefined) {
        sanitized.descripcion = typeof req.body.descripcion === "string" ? req.body.descripcion.trim() : req.body.descripcion;
    }

    if (req.body.precio !== undefined && req.body.precio !== "") {
        const precio = Number(req.body.precio);
        if (!Number.isFinite(precio) || precio < 0) {
            return res.status(400).json({ message: "El precio debe ser un número mayor o igual a 0" });
        }
        sanitized.precio = precio;
    }

    if (req.body.ingredientes !== undefined && req.body.ingredientes !== "") {
        const ingredientes = parseIngredientes(req.body.ingredientes);
        if (ingredientes === null) {
            return res.status(400).json({ message: "El formato de ingredientes es inválido" });
        }
        sanitized.ingredientes = ingredientes;
    }

    req.body.sanitizedInput = sanitized;
    next();
}

async function findAll(_req: Request, res: Response) {
    try {
        const hamburguesas = await repository.findAll();
        return res.json({ data: hamburguesas });
    } catch (error) {
        console.error("Error al obtener hamburguesas:", error);
        return res.status(500).send({ message: "Error al obtener las hamburguesas" });
    }
}

async function findOne(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idHamburguesa);
    if (!id) {
        return res.status(400).send({ message: "ID de hamburguesa inválido" });
    }

    try {
        const hamburguesa = await repository.findOne({ id: String(id) });
        if (!hamburguesa) {
            return res.status(404).send({ message: "Hamburguesa Not Found" });
        }
        return res.json(hamburguesa);
    } catch (error) {
        console.error("Error al obtener hamburguesa:", error);
        return res.status(500).send({ message: "Error al obtener la hamburguesa" });
    }
}

async function getIngredientes(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idHamburguesa);
    if (!id) {
        return res.status(400).send({ message: "ID de hamburguesa inválido" });
    }

    try {
        const ingredientes = await repository.getIngredientes(id);
        return res.json({ data: ingredientes });
    } catch (error) {
        console.error("Error al obtener ingredientes de hamburguesa:", error);
        return res.status(500).send({ message: "Error al obtener ingredientes" });
    }
}

async function add(req: Request, res: Response) {
    try {
        const data = req.body.sanitizedInput || {};
        if (!data.nombre || !data.descripcion) {
            return res.status(400).send({ message: "Nombre y descripción son obligatorios" });
        }

        const hamburguesaInput = new Hamburguesa(data.nombre, data.descripcion, data.precio) as Hamburguesa & {
            ingredientes?: IngredienteRecetaInput[];
        };
        if (req.file?.filename) {
            hamburguesaInput.imagen = req.file.filename;
        }
        if (data.ingredientes !== undefined) {
            hamburguesaInput.ingredientes = data.ingredientes;
        }

        const hamburguesa = await repository.add(hamburguesaInput);
        return res.status(201).send({ message: "HAMBURGUESA CREADA", data: hamburguesa });
    } catch (error) {
        console.error("Error al crear hamburguesa:", error);
        return res.status(500).send({ message: "Error al crear la hamburguesa" });
    }
}

async function update(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idHamburguesa);
    if (!id) {
        return res.status(400).send({ message: "ID de hamburguesa inválido" });
    }

    try {
        const data = { ...(req.body.sanitizedInput || {}) };
        if (req.file?.filename) {
            data.imagen = req.file.filename;
        }

        if (data.nombre !== undefined && !data.nombre) {
            return res.status(400).send({ message: "El nombre no puede estar vacío" });
        }
        if (data.descripcion !== undefined && !data.descripcion) {
            return res.status(400).send({ message: "La descripción no puede estar vacía" });
        }

        const hamburguesa = await repository.update(String(id), data);
        if (!hamburguesa) {
            return res.status(404).send({ message: "Hamburguesa Not Found" });
        }
        return res.status(200).send({ message: "HAMBURGUESA MODIFICADA CORRECTAMENTE", data: hamburguesa });
    } catch (error) {
        console.error("Error al modificar hamburguesa:", error);
        return res.status(500).send({ message: "Error al modificar la hamburguesa" });
    }
}

async function remove(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idHamburguesa);
    if (!id) {
        return res.status(400).send({ message: "ID de hamburguesa inválido" });
    }

    try {
        const hamburguesa = await repository.delete({ id: String(id) });
        if (!hamburguesa) {
            return res.status(404).send({ message: "Hamburguesa no encontrada" });
        }
        return res.status(200).send({ message: "HAMBURGUESA ELIMINADA CORRECTAMENTE" });
    } catch (error) {
        console.error("Error al eliminar hamburguesa:", error);
        return res.status(500).send({ message: "Error al eliminar la hamburguesa" });
    }
}

export { sanitizeHamburguesaInput, upload, handleImageUpload, findAll, findOne, getIngredientes, add, update, remove };
