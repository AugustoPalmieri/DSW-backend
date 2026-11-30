import { Router } from "express";
import { sanitizeHamburguesaInput, handleImageUpload, findAll, findOne, getIngredientes, add, update, remove } from "./hamburguesa.controler.js";
import { adminMiddleware } from "../middleware/auth.js";

export const hamburguesaRouter = Router();

hamburguesaRouter.get("/", findAll);
hamburguesaRouter.get("/:idHamburguesa", findOne);
hamburguesaRouter.get("/:idHamburguesa/ingredientes", getIngredientes);
hamburguesaRouter.post("/", adminMiddleware, handleImageUpload, sanitizeHamburguesaInput, add);
hamburguesaRouter.put("/:idHamburguesa", adminMiddleware, handleImageUpload, sanitizeHamburguesaInput, update);
hamburguesaRouter.delete("/:idHamburguesa", adminMiddleware, remove);
