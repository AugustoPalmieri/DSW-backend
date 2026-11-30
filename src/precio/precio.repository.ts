import { pool } from "../shared/db/conn.mysql.js";
import { RowDataPacket } from "mysql2";

export class PrecioRepository {
    public async getPrecioActual(idHamburguesa: number): Promise<number | null> {
        if (!Number.isInteger(idHamburguesa) || idHamburguesa <= 0) {
            return null;
        }
        const [rows] = await pool.query<RowDataPacket[]>(
            `SELECT precio FROM precios
             WHERE idHamburguesa = ? AND fechaVigencia <= CURDATE()
             ORDER BY fechaVigencia DESC LIMIT 1`,
            [idHamburguesa]
        );
        return rows.length > 0 && rows[0].precio !== null ? Number(rows[0].precio) : null;
    }
}
