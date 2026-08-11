import { Router } from "express";
import { getRoster } from "../controllers/roster.controller";

const router = Router();

router.get("/:id/roster", getRoster);

export default router;
