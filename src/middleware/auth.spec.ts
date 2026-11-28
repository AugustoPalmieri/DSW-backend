import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { authMiddleware, adminMiddleware } from "./auth.js";

jest.mock("jsonwebtoken");

describe("authMiddleware y adminMiddleware", () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test_jwt_secret";
    mockRequest = {};
    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    mockNext = jest.fn();
  });

  describe("authMiddleware", () => {
    it("debe retornar 401 si no se proporciona el token", () => {
      mockRequest.header = jest.fn().mockReturnValue(undefined);

      authMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith({
        error: "Acceso denegado. Token no proporcionado.",
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("debe retornar 401 si el prefijo Bearer falta", () => {
      mockRequest.header = jest.fn().mockReturnValue("Token abc.def.ghi");

      authMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("debe retornar 401 si el token es inválido", () => {
      mockRequest.header = jest.fn().mockReturnValue("Bearer invalid.token");
      (jwt.verify as jest.Mock).mockImplementation(() => {
        throw new Error("Invalid token");
      });

      authMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith({ error: "Token inválido." });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("debe retornar 401 con mensaje de expiración si el token expiró", () => {
      mockRequest.header = jest.fn().mockReturnValue("Bearer expired.token");
      (jwt.verify as jest.Mock).mockImplementation(() => {
        const err: any = new Error("jwt expired");
        err.name = "TokenExpiredError";
        throw err;
      });

      authMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith({ error: "Token expirado." });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("debe llamar a next() si el token es válido", () => {
      const validToken = "valid.token";
      const mockDecoded = { idCliente: 1, email: "test@test.com", rol: "cliente" };
      mockRequest.header = jest.fn().mockReturnValue(`Bearer ${validToken}`);
      (jwt.verify as jest.Mock).mockReturnValue(mockDecoded);

      authMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(jwt.verify).toHaveBeenCalledWith(validToken, process.env.JWT_SECRET!.trim());
      expect((mockRequest as any).user).toEqual(mockDecoded);
      expect(mockNext).toHaveBeenCalled();
    });
  });

  describe("adminMiddleware", () => {
    it("debe retornar 401 si falta el token", () => {
      mockRequest.header = jest.fn().mockReturnValue(undefined);

      adminMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("debe retornar 403 si el usuario no tiene rol admin", () => {
      mockRequest.header = jest.fn().mockReturnValue("Bearer client.token");
      (jwt.verify as jest.Mock).mockReturnValue({ idCliente: 5, rol: "cliente" });

      adminMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockResponse.status).toHaveBeenCalledWith(403);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("debe retornar 401 si el token admin es inválido o expirado", () => {
      mockRequest.header = jest.fn().mockReturnValue("Bearer invalid.admin.token");
      (jwt.verify as jest.Mock).mockImplementation(() => {
        const err: any = new Error("jwt expired");
        err.name = "TokenExpiredError";
        throw err;
      });

      adminMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect(mockResponse.status).toHaveBeenCalledWith(401);
      expect(mockResponse.json).toHaveBeenCalledWith({ error: "Token expirado." });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("debe llamar a next() si el token tiene rol admin", () => {
      const mockAdmin = { email: "admin@ejemplo.com", rol: "admin" };
      mockRequest.header = jest.fn().mockReturnValue("Bearer valid.admin.token");
      (jwt.verify as jest.Mock).mockReturnValue(mockAdmin);

      adminMiddleware(mockRequest as Request, mockResponse as Response, mockNext);

      expect((mockRequest as any).admin).toEqual(mockAdmin);
      expect(mockNext).toHaveBeenCalled();
    });
  });
});
