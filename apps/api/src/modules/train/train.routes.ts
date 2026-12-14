import { Router } from "express";
import trainController from "./train.controller.ts";

export const trainRouter = Router();

trainRouter.get('/', trainController.getAllTrains)