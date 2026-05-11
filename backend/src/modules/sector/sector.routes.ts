import { Router } from "express";
import { sectorController } from "./sector.controller.js";

const router = Router();

router.get("/", sectorController.listEnabled);

export const sectorRoutes = router;
