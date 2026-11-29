import { Request, Response, NextFunction } from "express";
import { ClienteRepository, ClienteUpdateInput } from "./cliente.repository.js";
import { Cliente } from "./cliente.entity.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const repository = new ClienteRepository();
const MIN_PASSWORD_LENGTH = 8;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parsePositiveIntId(rawId: string): number | null {
    if (!/^\d+$/.test(rawId)) return null;
    const id = Number.parseInt(rawId, 10);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function canAccessCliente(req: Request, targetId: number): boolean {
    const user = (req as any).user;
    if (!user) return false;
    return user.rol === "admin" || Number(user.idCliente) === targetId;
}

function sanitizeClienteInput(req: Request, _res: Response, next: NextFunction) {
    const sanitized: Record<string, any> = {};
    const allowedFields = ["nombre", "apellido", "telefono", "email", "direccion", "password"] as const;

    for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
            sanitized[field] = typeof req.body[field] === "string" && field !== "password"
                ? req.body[field].trim()
                : req.body[field];
        }
    }

    req.body.sanitizedData = sanitized;
    next();
}

async function findAll(_req: Request, res: Response) {
    try {
        const clientes = await repository.findAll();
        return res.json({ data: clientes });
    } catch (error) {
        console.error("Error al obtener clientes:", error);
        return res.status(500).json({ error: "Error interno del servidor" });
    }
}

async function findOne(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idCliente);
    if (!id) {
        return res.status(400).json({ error: "ID de cliente inválido" });
    }

    if (!canAccessCliente(req, id)) {
        return res.status(403).json({ error: "Acceso denegado" });
    }

    try {
        const cliente = await repository.findOne({ id: String(id) });
        if (!cliente) {
            return res.status(404).send({ message: "Cliente Not Found" });
        }
        return res.json(cliente);
    } catch (error) {
        console.error("Error al obtener cliente:", error);
        return res.status(500).json({ error: "Error interno del servidor" });
    }
}

async function add(req: Request, res: Response) {
    const data = req.body.sanitizedData || req.body;
    const nombre = typeof data.nombre === "string" ? data.nombre.trim() : "";
    const apellido = typeof data.apellido === "string" ? data.apellido.trim() : "";
    const telefono = typeof data.telefono === "string" ? data.telefono.trim() : "";
    const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
    const direccion = typeof data.direccion === "string" ? data.direccion.trim() : undefined;
    const password = typeof data.password === "string" ? data.password : "";

    if (!nombre || !apellido || !email || !password) {
        return res.status(400).json({ error: "Todos los campos son obligatorios" });
    }

    if (!EMAIL_REGEX.test(email)) {
        return res.status(400).json({ error: "Formato de email inválido" });
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({
            error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`
        });
    }

    try {
        const clienteExistente = await repository.findByEmail(email);
        if (clienteExistente) {
            return res.status(400).json({ error: "El email ya está registrado" });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const nuevoCliente = new Cliente(
            nombre,
            apellido,
            telefono,
            email,
            direccion,
            hashedPassword
        );

        const clienteCreado = await repository.add(nuevoCliente);
        return res.status(201).json({ message: "Usuario registrado exitosamente", data: clienteCreado });
    } catch (error: any) {
        if (error?.code === "ER_DUP_ENTRY") {
            return res.status(400).json({ error: "El email ya está registrado" });
        }
        console.error("Error al crear cliente:", error);
        return res.status(500).json({ error: "Error al crear el cliente" });
    }
}

async function addRapido(req: Request, res: Response) {
    const nombre = typeof req.body?.nombre === "string" ? req.body.nombre.trim() : "";
    const apellido = typeof req.body?.apellido === "string" ? req.body.apellido.trim() : "";
    const telefono = typeof req.body?.telefono === "string" ? req.body.telefono.trim() : "";

    if (!nombre || !apellido || !telefono) {
        return res.status(400).json({ error: "Nombre, apellido y teléfono son obligatorios" });
    }

    const nuevoCliente = new Cliente(
        nombre,
        apellido,
        telefono,
        undefined,
        undefined,
        "SIN_PASSWORD"
    );

    try {
        const clienteCreado = await repository.add(nuevoCliente);
        return res.status(201).json({ message: "Cliente registrado exitosamente", data: clienteCreado });
    } catch (error) {
        console.error("Error en registro rápido:", error);
        return res.status(500).json({ error: "Error al crear el cliente" });
    }
}

async function update(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idCliente);
    if (!id) {
        return res.status(400).json({ error: "ID de cliente inválido" });
    }

    if (!canAccessCliente(req, id)) {
        return res.status(403).json({ error: "Acceso denegado" });
    }

    const sanitizedData = req.body.sanitizedData || {};
    const updatePayload: ClienteUpdateInput = {};

    if (sanitizedData.nombre !== undefined) updatePayload.nombre = sanitizedData.nombre;
    if (sanitizedData.apellido !== undefined) updatePayload.apellido = sanitizedData.apellido;
    if (sanitizedData.telefono !== undefined) updatePayload.telefono = sanitizedData.telefono;
    if (sanitizedData.direccion !== undefined) updatePayload.direccion = sanitizedData.direccion;

    if (sanitizedData.email !== undefined) {
        const email = String(sanitizedData.email).trim().toLowerCase();
        if (email && !EMAIL_REGEX.test(email)) {
            return res.status(400).json({ error: "Formato de email inválido" });
        }
        updatePayload.email = email || undefined;
    }

    if (typeof sanitizedData.password === "string" && sanitizedData.password.length > 0) {
        if (sanitizedData.password.length < MIN_PASSWORD_LENGTH) {
            return res.status(400).json({
                error: `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`
            });
        }
        const salt = await bcrypt.genSalt(10);
        updatePayload.passwordHash = await bcrypt.hash(sanitizedData.password, salt);
    }

    try {
        if (updatePayload.email) {
            const existing = await repository.findByEmail(updatePayload.email);
            if (existing && existing.idCliente !== id) {
                return res.status(400).json({ error: "El email ya está registrado" });
            }
        }

        const cliente = await repository.update(String(id), updatePayload);
        if (!cliente) {
            return res.status(404).send({ message: "Cliente Not Found" });
        }

        return res.status(200).send({
            message: "CLIENTE MODIFICADO CORRECTAMENTE",
            data: cliente
        });
    } catch (error: any) {
        if (error?.code === "ER_DUP_ENTRY") {
            return res.status(400).json({ error: "El email ya está registrado" });
        }
        console.error("Error al actualizar el cliente:", error);
        return res.status(500).send({ error: "Error al actualizar el cliente" });
    }
}

async function remove(req: Request, res: Response) {
    const id = parsePositiveIntId(req.params.idCliente);
    if (!id) {
        return res.status(400).json({ error: "ID de cliente inválido" });
    }

    try {
        const cliente = await repository.delete({ id: String(id) });
        if (!cliente) {
            return res.status(404).send({ message: "Cliente Not Found" });
        }
        return res.status(200).send({ message: "CLIENTE ELIMINADO CORRECTAMENTE" });
    } catch (error) {
        console.error("Error al eliminar cliente:", error);
        return res.status(500).send({ message: "Error al eliminar el cliente" });
    }
}

async function findByEmail(req: Request, res: Response) {
    try {
        const email = String(req.params.email || "").trim().toLowerCase();
        const cliente = await repository.findByEmail(email);
        if (!cliente) {
            return res.status(404).send({ message: "Cliente Not Found" });
        }
        return res.json(cliente);
    } catch (error) {
        console.error("Error al buscar cliente por email:", error);
        return res.status(500).json({ error: "Error interno del servidor" });
    }
}

async function login(req: Request, res: Response) {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!email || !password) {
        return res.status(400).json({ error: "Todos los campos son obligatorios" });
    }

    try {
        const cliente = await repository.findAuthByEmail(email);
        if (!cliente) {
            return res.status(400).json({ error: "Credenciales inválidas" });
        }

        if (!cliente.passwordHash || cliente.passwordHash === "SIN_PASSWORD") {
            return res.status(400).json({ error: "Este cliente no tiene contraseña configurada. Contacte al administrador." });
        }

        const isMatch = await bcrypt.compare(password, cliente.passwordHash);
        if (!isMatch) {
            return res.status(400).json({ error: "Credenciales inválidas" });
        }

        if (!process.env.JWT_SECRET?.trim()) {
            return res.status(500).json({ error: "La clave secreta no está definida en el entorno" });
        }

        const token = jwt.sign(
            { idCliente: cliente.idCliente, email: cliente.email, rol: "cliente" },
            process.env.JWT_SECRET,
            { expiresIn: "1h" }
        );

        return res.status(200).json({
            token,
            cliente: {
                idCliente: cliente.idCliente,
                email: cliente.email
            },
            message: "Inicio de sesión exitoso"
        });
    } catch (error) {
        console.error("Error al intentar iniciar sesión:", error);
        return res.status(500).json({ error: "Error interno del servidor" });
    }
}

export { sanitizeClienteInput, findAll, findOne, add, addRapido, update, remove, findByEmail, login };
