    import User from "../models/users.js";
    import bcrypt from "bcrypt";
    import crypto from "crypto";
    import jwt from "jsonwebtoken";
    import config from "../config/config.js";
    import Session from "../models/session.js";
    import otpModel from "../models/otp.js";
    import { sendEmail } from "../services/email.service.js";
    import { generateOtp, getOtpHtml } from "../utils/util.js";

    export async function registerUser(req, res) {
        const { username, email, password } = req.body;
        if (!username || !email || !password) {
            return res.status(400).json({ message: "All fields are required" });
        }
        
        const isAlreadyRegistered = await User.findOne({
            $or: [{ username }, { email }]
        });

        if (isAlreadyRegistered) {
            return res.status(409).json({ message: "Username or email already exists" });
        }
    
        const hashedPassword = await bcrypt.hash(password, 10);
        const user = new User({  //we can also use User.create() instead of new User() and save()
            username,
            email,
            password: hashedPassword
        });
        await user.save();

        //or
        // const newUser = await User.create({
        //     username,
        //     email,
        //     password: hashedPassword
        // });

        //jwt token generation

    const otp = generateOtp();
    const html = getOtpHtml(otp);

    const otpHash = crypto.createHash("sha256").update(otp).digest("hex");
    await otpModel.create({
        email,
        user: user._id,
        otpHash
    })

    await sendEmail(email, "OTP Verification", `Your OTP code is ${otp}`, html)

    res.status(201).json({
        message: "User registered successfully",
        user: {
            username: user.username,
            email: user.email,
            verified: user.verified
        },
    })
    }

    export async function loginUser(req, res) {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: "Email and password are required" });
        }
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        if (!user.verified) {
        return res.status(401).json({message: "Email not verified"})
        }

        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
            return res.status(401).json({ message: "Invalid email or password" });
        }
        const refreshtoken = jwt.sign({ id: user._id }, config.JWT_SECRET, { expiresIn: "7d" });

        const hashedrefreshtoken = crypto.createHash("sha256").update(refreshtoken).digest("hex");

        const session = await Session.create({
            userId: user._id,
            refreshTokenHash: hashedrefreshtoken,
            expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
            userAgent: req.headers["user-agent"],
            ipAddress: req.ip,
        });
        //-----------------------------------------------------------------------------------------------------------
        
        //one session per device (user agent)
        // await Session.deleteMany({
        // userId: user._id,
        // userAgent: req.headers["user-agent"]
        // });

        //one session for all devices with same user agent 
        // await Session.deleteMany({
        // userId: user._id,
        // userAgent: req.headers["user-agent"]
        // });

        //then create new session and token as above

        //-----------------------------------------------------------------------------------------------------------
        const accessToken = jwt.sign({ id: user._id, session: session._id }, config.JWT_SECRET, { expiresIn: "15m" });

        res.cookie("refreshtoken", refreshtoken, {
            httpOnly: true,
            secure: true,
            sameSite: "strict",
            maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
        });
        res.status(200).json({ message: "Login successful", token: accessToken });
    }

    export async function getUser(req, res) {
        const authHeader = req.headers.authorization;
        if (!authHeader) {
            return res.status(401).json({ message: "Authorization header is required" });
        }

        const token = authHeader.split(" ")[1];
        if (!token) {
            return res.status(401).json({ message: "Invalid token" });
        }

        try {
            const decoded = jwt.verify(token, config.JWT_SECRET);
            const user = await User.findById(decoded.id).select("-password");
            if (!user) {
                return res.status(404).json({ message: "User not found" });
            }
            res.json({ user });
        } catch (error) {
            res.status(401).json({ message: "Invalid token" });
        }
    }

    export async function refreshAccessToken(req, res) {
        try {
        const refreshtoken = req.cookies.refreshtoken;

        if (!refreshtoken) {
            return res.status(401).json({
                message: "Refresh token is required"
            });
        }

        // Verify JWT signature
        const decoded = jwt.verify(
            refreshtoken,
            config.JWT_SECRET
        );

        // Hash incoming refresh token
        const hashedrefreshtoken = crypto.createHash("sha256").update(refreshtoken).digest("hex");

        // Find active session
        const session = await Session.findOne({
            userId: decoded.id,
            refreshTokenHash: hashedrefreshtoken,
            revokedAt: null
        });

        if (!session) {
            return res.status(401).json({
                message: "Invalid session"
            });
        }

        // Generate NEW refresh token
        const newrefreshtoken = jwt.sign({id: decoded.id},config.JWT_SECRET,{expiresIn: "7d"});

        // Hash new refresh token
        const newrefreshtokenHash = crypto.createHash("sha256").update(newrefreshtoken).digest("hex");

        // Update session (rotation)
        session.refreshTokenHash = newrefreshtokenHash;
        session.lastUsedAt = new Date();
        session.expiresAt = new Date(
            Date.now() + 7 * 24 * 60 * 60 * 1000
        );

        await session.save();

        // New access token
        const accessToken = jwt.sign(
            {id: decoded.id,session: session._id},config.JWT_SECRET,{ expiresIn: "15m"}
        );

        // Replace old refresh token cookie
        res.cookie(
            "refreshtoken",
            newrefreshtoken,
            {
                httpOnly: true,
                secure: true,
                sameSite: "strict",
                maxAge: 7 * 24 * 60 * 60 * 1000
            }
        );
        return res.status(200).json({accessToken});

        } catch (error) {
            return res.status(401).json({message: "Invalid or expired refresh token"});
        }
    }

    export async function logoutUser(req, res) {
        try {
            const refreshtoken = req.cookies.refreshtoken;
            if (!refreshtoken) {
                return res.status(400).json({ message: "Refresh token is required" });
            }
            const decoded = jwt.verify(refreshtoken, config.JWT_SECRET);
            const hashedrefreshtoken = crypto.createHash("sha256").update(refreshtoken).digest("hex");

            const session = await Session.findOne({
                userId: decoded.id,
                refreshTokenHash: hashedrefreshtoken,
                revokedAt: null
            });
            if (!session) {
                return res.status(400).json({ message: "Invalid session" });
            }
            session.revokedAt = new Date();
            await session.save();
            res.clearCookie("refreshtoken", {
                httpOnly: true,
                secure: true,
                sameSite: "strict"
            });
            res.status(200).json({ message: "Logged out successfully" });
        } catch (error) {
            res.status(400).json({ message: "Invalid refresh token" });
        }
    }

    export async function logoutAllDevices(req, res) {
        try {
            const authHeader = req.headers.authorization; //can also retrieve from cookie if we want 
            if (!authHeader) {
                return res.status(401).json({ message: "Authorization header is required" });
            }   
            const token = authHeader.split(" ")[1];
            if (!token) {
                return res.status(401).json({ message: "Invalid token" });
            }
            const decoded = jwt.verify(token, config.JWT_SECRET);
            await Session.updateMany(
                { userId: decoded.id, revokedAt: null },
                { revokedAt: new Date() }
            );
            res.clearCookie("refreshtoken", {
                httpOnly: true,
                secure: true,
                sameSite: "strict"
            });
            res.status(200).json({ message: "Logged out from all devices successfully" });
        } catch (error) {
            res.status(400).json({ message: "Invalid token" });
        }
    }

   export async function verifyEmail(req, res) {
    const { otp, email } = req.body;
    const otpHash = crypto
        .createHash("sha256")
        .update(otp)
        .digest("hex");

    const otpDoc = await otpModel.findOne({
        email,otpHash
    });

    if (!otpDoc) {
        return res.status(400).json({
            message: "Invalid OTP"
        });
    }

    const age =
        Date.now() -
        otpDoc.createdAt.getTime();

    if (age > 5 * 60 * 1000) {
        await otpModel.deleteMany({//as we have set TTL index on otp collection, it will automatically delete expired otp       documents after 5 minutes, so we don't need to manually delete them here
            user: otpDoc.user
        });

        return res.status(400).json({
            message: "OTP Expired"
        });
    }

    const user =
        await User.findByIdAndUpdate(
            otpDoc.user,
            { verified: true },
            { new: true }    //return the updated user document IMP NEW ONE
        );

    await otpModel.deleteMany({
        user: otpDoc.user
    });

    return res.status(200).json({
        message: "Email verified successfully",
        user
    });
}

    export async function resendOtp(req, res) {

    const { email } = req.body;

    const user = await User.findOne({ email });

    if (!user) {
        return res.status(404).json({
            message: "User not found"
        });
    }

    if (user.verified) {
        return res.status(400).json({
            message: "User already verified"
        });
    }

    await otpModel.deleteMany({
        user: user._id
    });

    const otp = generateOtp();

    const otpHash = crypto
        .createHash("sha256")
        .update(otp)
        .digest("hex");

    await otpModel.create({
        email,
        user: user._id,
        otpHash
    });

    await sendEmail(
        email,
        "OTP Verification",
        `Your OTP is ${otp}`,
        getOtpHtml(otp)
    );

    return res.status(200).json({
        message: "OTP resent successfully"
    });
}