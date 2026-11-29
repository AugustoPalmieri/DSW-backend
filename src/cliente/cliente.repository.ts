import { Repository } from "../shared/repository.js";
import { Cliente } from "./cliente.entity.js";
import { pool } from "../shared/db/conn.mysql.js";
import { ResultSetHeader, RowDataPacket } from "mysql2";

const PUBLIC_COLUMNS = "idCliente, nombre, apellido, telefono, email, direccion";

export type ClienteUpdateInput = Partial<Pick<Cliente, "nombre" | "apellido" | "telefono" | "email" | "direccion" | "passwordHash">>;

export class ClienteRepository implements Repository<Cliente> {
    public async findAll(): Promise<Cliente[] | undefined> {
        const [clientes] = await pool.query<RowDataPacket[]>(
            `SELECT ${PUBLIC_COLUMNS} FROM clientes WHERE activo = TRUE`
        );
        return clientes as Cliente[];
    }

    public async findOne(item: { id: string }): Promise<Cliente | undefined> {
        const id = Number.parseInt(item.id, 10);
        if (isNaN(id) || id <= 0) {
            return undefined;
        }
        const [clientes] = await pool.query<RowDataPacket[]>(
            `SELECT ${PUBLIC_COLUMNS} FROM clientes WHERE idCliente = ? AND activo = TRUE LIMIT 1`,
            [id]
        );
        if (clientes.length === 0) {
            return undefined;
        }
        return clientes[0] as Cliente;
    }

    public async add(clienteInput: Cliente): Promise<Cliente | undefined> {
        const clienteRow = {
            nombre: clienteInput.nombre,
            apellido: clienteInput.apellido,
            telefono: clienteInput.telefono,
            email: clienteInput.email ?? null,
            direccion: clienteInput.direccion ?? null,
            passwordHash: clienteInput.passwordHash
        };
        const [result] = await pool.query<ResultSetHeader>("INSERT INTO clientes SET ?", [clienteRow]);
        return {
            idCliente: result.insertId,
            nombre: clienteInput.nombre,
            apellido: clienteInput.apellido,
            telefono: clienteInput.telefono,
            email: clienteInput.email,
            direccion: clienteInput.direccion
        } as Cliente;
    }

    public async update(id: string, clienteInput: ClienteUpdateInput): Promise<Cliente | undefined> {
        const clienteId = Number.parseInt(id, 10);
        if (isNaN(clienteId) || clienteId <= 0) {
            return undefined;
        }

        const updateFields: Record<string, any> = {};
        const allowedKeys: (keyof ClienteUpdateInput)[] = [
            "nombre",
            "apellido",
            "telefono",
            "email",
            "direccion",
            "passwordHash"
        ];

        for (const key of allowedKeys) {
            if (clienteInput[key] !== undefined) {
                updateFields[key] = clienteInput[key];
            }
        }

        if (Object.keys(updateFields).length === 0) {
            return await this.findOne({ id });
        }

        const [result] = await pool.query<ResultSetHeader>(
            "UPDATE clientes SET ? WHERE idCliente = ? AND activo = TRUE",
            [updateFields, clienteId]
        );

        if (result.affectedRows === 0) {
            return undefined;
        }

        return await this.findOne({ id });
    }

    public async delete(item: { id: string }): Promise<Cliente | undefined> {
        const clienteToDelete = await this.findOne(item);
        if (!clienteToDelete) return undefined;

        const clienteId = Number.parseInt(item.id, 10);
        await pool.query("UPDATE clientes SET activo = FALSE WHERE idCliente = ? AND activo = TRUE", [clienteId]);
        return clienteToDelete;
    }

    public async findByEmail(email: string): Promise<Cliente | undefined> {
        const [clientes] = await pool.query<RowDataPacket[]>(
            `SELECT ${PUBLIC_COLUMNS} FROM clientes WHERE LOWER(email) = LOWER(?) AND activo = TRUE LIMIT 1`,
            [email]
        );
        if (clientes.length === 0) {
            return undefined;
        }
        return clientes[0] as Cliente;
    }

    public async findAuthByEmail(email: string): Promise<Cliente | undefined> {
        const [clientes] = await pool.query<RowDataPacket[]>(
            `SELECT ${PUBLIC_COLUMNS}, passwordHash FROM clientes WHERE LOWER(email) = LOWER(?) AND activo = TRUE LIMIT 1`,
            [email]
        );
        if (clientes.length === 0) {
            return undefined;
        }
        return clientes[0] as Cliente;
    }
}
