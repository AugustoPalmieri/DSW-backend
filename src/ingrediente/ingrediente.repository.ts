import { Repository } from "../shared/repository.js";
import { Ingrediente } from "./ingrediente.entity.js";
import { pool } from "../shared/db/conn.mysql.js";
import { ResultSetHeader, RowDataPacket } from "mysql2";

const PUBLIC_COLUMNS = "codIngrediente, descripcion, stock";

export type IngredienteUpdateInput = Partial<Pick<Ingrediente, "descripcion" | "stock">>;

function mapRow(row: RowDataPacket): Ingrediente {
    return {
        codIngrediente: Number(row.codIngrediente),
        descripcion: String(row.descripcion ?? ""),
        stock: Number(row.stock ?? 0)
    };
}

export class IngredienteRepository implements Repository<Ingrediente> {
    public async findAll(): Promise<Ingrediente[] | undefined> {
        const [rows] = await pool.query<RowDataPacket[]>(
            `SELECT ${PUBLIC_COLUMNS} FROM ingredientes WHERE activo = TRUE`
        );
        return rows.map(mapRow);
    }

    public async findOne(item: { id: string }): Promise<Ingrediente | undefined> {
        const id = Number.parseInt(item.id, 10);
        if (isNaN(id) || id <= 0) {
            return undefined;
        }
        const [rows] = await pool.query<RowDataPacket[]>(
            `SELECT ${PUBLIC_COLUMNS} FROM ingredientes WHERE codIngrediente = ? AND activo = TRUE LIMIT 1`,
            [id]
        );
        if (rows.length === 0) {
            return undefined;
        }
        return mapRow(rows[0]);
    }

    public async findByDescripcion(descripcion: string, excludeId?: number): Promise<Ingrediente | undefined> {
        const query = excludeId
            ? `SELECT ${PUBLIC_COLUMNS} FROM ingredientes WHERE LOWER(descripcion) = LOWER(?) AND activo = TRUE AND codIngrediente <> ? LIMIT 1`
            : `SELECT ${PUBLIC_COLUMNS} FROM ingredientes WHERE LOWER(descripcion) = LOWER(?) AND activo = TRUE LIMIT 1`;
        const params = excludeId ? [descripcion.trim(), excludeId] : [descripcion.trim()];
        const [rows] = await pool.query<RowDataPacket[]>(query, params);
        return rows.length > 0 ? mapRow(rows[0]) : undefined;
    }

    public async add(ingredienteInput: Ingrediente): Promise<Ingrediente | undefined> {
        const descripcion = ingredienteInput.descripcion.trim();
        const stock = Number(ingredienteInput.stock);

        const [result] = await pool.query<ResultSetHeader>(
            "INSERT INTO ingredientes SET ?",
            [{ descripcion, stock }]
        );

        return {
            codIngrediente: result.insertId,
            descripcion,
            stock
        };
    }

    public async update(id: string, ingredienteInput: IngredienteUpdateInput): Promise<Ingrediente | undefined> {
        const ingredienteId = Number.parseInt(id, 10);
        if (isNaN(ingredienteId) || ingredienteId <= 0) {
            return undefined;
        }

        const updateFields: Record<string, any> = {};
        if (ingredienteInput.descripcion !== undefined) {
            updateFields.descripcion = ingredienteInput.descripcion.trim();
        }
        if (ingredienteInput.stock !== undefined) {
            updateFields.stock = Number(ingredienteInput.stock);
        }

        if (Object.keys(updateFields).length === 0) {
            return await this.findOne({ id });
        }

        const [result] = await pool.query<ResultSetHeader>(
            "UPDATE ingredientes SET ? WHERE codIngrediente = ? AND activo = TRUE",
            [updateFields, ingredienteId]
        );

        if (result.affectedRows === 0) {
            return undefined;
        }

        return await this.findOne({ id });
    }

    public async delete(item: { id: string }): Promise<Ingrediente | undefined> {
        const ingredienteToDelete = await this.findOne(item);
        if (!ingredienteToDelete) return undefined;

        const ingredienteId = Number.parseInt(item.id, 10);
        await pool.query(
            "UPDATE ingredientes SET activo = FALSE WHERE codIngrediente = ? AND activo = TRUE",
            [ingredienteId]
        );
        return ingredienteToDelete;
    }
}
