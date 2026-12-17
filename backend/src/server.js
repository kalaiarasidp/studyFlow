require('dotenv').config();
const http = require('http');
const app = require('./app');
const connectDB = require('./config/db');

const PORT = process.env.PORT || 5000;

// Create an HTTP server so Socket.IO can share the same port as Express
const server = http.createServer(app);

// Initialise Socket.IO on the shared HTTP server
const { initSocket } = require('./sockets');
initSocket(server);

const start = async () => {
  await connectDB();
  const { startDeadlineReminderJob } = require('./jobs/deadlineReminderJob');
  startDeadlineReminderJob();
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`);
  });
};

start();
