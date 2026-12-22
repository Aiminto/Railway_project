import { Router } from "express";
import { trainRouter } from "../modules/train/train.routes.ts";
import AvailabilityRouter from "../modules/availability/availability.route.ts";
import { paymentRouter } from "../modules/payment/payment.routes.ts";
import { chatRouter } from "../modules/chat/chat.routes.ts";

const router = Router();
router.use('/trains', trainRouter)
router.use('/payments', paymentRouter)
router.use('/availability', AvailabilityRouter)
router.use("/chats", chatRouter)

export default router;