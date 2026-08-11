import { Router } from "express";
import { listClasses } from "../controllers/classes.controller";

const router = Router();

router.get("/", listClasses);

export default router;
