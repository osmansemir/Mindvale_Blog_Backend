import winston from "winston";

// Define log levels
const levels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  debug: 4,
};

// Define colors for each level
const colors = {
  error: "red",
  warn: "yellow",
  info: "green",
  http: "magenta",
  debug: "blue",
};

// Tell winston about our colors
winston.addColors(colors);

// Readable, coloured lines for development, and plain JSON lines in
// production, where the host collects the console output
const developmentFormat = winston.format.combine(
  winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  winston.format.colorize({ all: true }),
  winston.format.printf(
    (info) => `${info.timestamp} [${info.level}]: ${info.message}`,
  ),
);
const productionFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.json(),
);

// Only the console: files on the host's disk would be lost at each deploy
// and grow without limit until then
const transports = [
  new winston.transports.Console({
    format:
      process.env.NODE_ENV === "production"
        ? productionFormat
        : developmentFormat,
  }),
];

// Create logger
const logger = winston.createLogger({
  level: process.env.NODE_ENV === "production" ? "info" : "debug",
  levels,
  transports,
});

export default logger;
