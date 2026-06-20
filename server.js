import app from './src/app.js';
import connectDB from './src/config/database.js';
import authRoutes from './src/routes/auth.js';

connectDB();

app.use('/api', authRoutes);

app.listen(3000, () => {
    console.log('Server is running on port 3000');
});