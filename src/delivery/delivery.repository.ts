import { pool } from "../shared/db/conn.mysql.js";
import { Delivery } from "./delivery.entity.js";
import { RowDataPacket, ResultSetHeader } from "mysql2";

export class DeliveryRepository {
    public async findLatest(): Promise<Delivery | undefined> {
        const [rows] = await pool.query<RowDataPacket[]>(
            "SELECT idDelivery, precio, fechaActualizacion FROM delivery ORDER BY fechaActualizacion DESC, idDelivery DESC LIMIT 1"
        );
        if (rows.length === 0) return undefined;
        const row = rows[0];
        return new Delivery(Number(row.idDelivery), Number(row.precio ?? 0), row.fechaActualizacion);
    }

    public async add(delivery: Delivery): Promise<Delivery> {
        const precio = Number(delivery.precio);
        const [result] = await pool.query<ResultSetHeader>(
            "INSERT INTO delivery (precio, fechaActualizacion) VALUES (?, ?)",
            [precio, delivery.fechaActualizacion]
        );
        return new Delivery(result.insertId, precio, delivery.fechaActualizacion);
    }

    public async findByFecha(fecha: Date): Promise<Delivery | undefined> {
        const [rows] = await pool.query<RowDataPacket[]>(
            "SELECT idDelivery, precio, fechaActualizacion FROM delivery WHERE fechaActualizacion = ? LIMIT 1",
            [fecha]
        );
        if (rows.length === 0) return undefined;
        const row = rows[0];
        return new Delivery(Number(row.idDelivery), Number(row.precio ?? 0), row.fechaActualizacion);
    }
}
