import { Router } from "express";
import * as authController from "../controllers/auth.controller.js";
const router=Router();

router.post('/register', authController.registerUser);
router.post('/login', authController.loginUser);
router.post('/refresh', authController.refreshAccessToken);
router.post('/logout', authController.logoutUser);
router.post('/logout-all', authController.logoutAllDevices);
router.get('/user', authController.getUser);
router.get("/verify-email", authController.verifyEmail)
router.post("/resend-otp", authController.resendOtp)
    
export default router;