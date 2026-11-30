export const MODALIDADES_PEDIDO = ["TAKEAWAY", "DELIVERY"] as const;
export type ModalidadPedido = (typeof MODALIDADES_PEDIDO)[number];

export const ESTADOS_PEDIDO = {
    PENDIENTE_PAGO: "PENDIENTE_PAGO",
    EN_PROCESO: "EN PROCESO",
    LISTO: "LISTO",
    ENTREGADO: "ENTREGADO",
    CANCELADO: "CANCELADO"
} as const;

export type EstadoPedido = (typeof ESTADOS_PEDIDO)[keyof typeof ESTADOS_PEDIDO];
export const ESTADOS_PEDIDO_VALIDOS: readonly string[] = Object.values(ESTADOS_PEDIDO);
