import mongoose from "mongoose";

const sessionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        refreshTokenHash: {
            type: String,
            required: true
        },
        userAgent: {
            type: String,
            default: null
        },
        ipAddress: {
            type: String,
            default: null
        },
        revokedAt: {
            type: Date,
            default: null,
            index: true
        },
        lastUsedAt: {
            type: Date,
            default: null
        },
        expiresAt: {
            type: Date,
            required: true,
            index: { expires: 0 }
        }
    },
    {
        timestamps: true
    }
);

sessionSchema.index({ userId: 1, revokedAt: 1 });

export default mongoose.model("Session", sessionSchema);
