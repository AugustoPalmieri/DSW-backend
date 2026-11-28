import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

function extractBearerToken(req: Request): string | null {
    const authHeader = req.header("Authorization");
    if (!authHeader) return null;

    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match) return null;

    const token = match[1].trim();
    return token.length > 0 ? token : null;
}

function getJwtSecret(): string | null {
    const secret = process.env.JWT_SECRET?.trim();
    return secret && secret.length > 0 ? secret : null;
}

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
    const token = extractBearerToken(req);

    if (!token) {
        return res.status(401).json({ error: "Acceso denegado. Token no proporcionado." });
    }

    const secret = getJwtSecret();
    if (!secret) {
        console.error("JWT_SECRET no definido en el entorno");
        return res.status(500).json({ error: "Error de configuración de autenticación." });
    }

    try {
        const decoded = jwt.verify(token, secret);
        (req as any).user = decoded;
        next();
    } catch (error: any) {
        const message = error?.name === "TokenExpiredError"
            ? "Token expirado."
            : "Token inválido.";
        return res.status(401).json({ error: message });
    }
}

export function adminMiddleware(req: Request, res: Response, next: NextFunction) {
    const token = extractBearerToken(req);

    if (!token) {
        return res.status(401).json({ error: "Acceso denegado. Se requiere autenticación de administrador." });
    }

    const secret = getJwtSecret();
    if (!secret) {
        console.error("JWT_SECRET no definido en el entorno");
        return res.status(500).json({ error: "Error de configuración de autenticación." });
    }

    try {
        const decoded: any = jwt.verify(token, secret);
        if (decoded.rol !== "admin") {
            return res.status(403).json({ error: "Acceso denegado. Se requiere rol de administrador." });
        }
        (req as any).admin = decoded;
        next();
    } catch (error: any) {
        const message = error?.name === "TokenExpiredError"
            ? "Token expirado."
            : "Token inválido.";
        return res.status(401).json({ error: message });
    }
}
