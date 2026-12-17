const {
  generateForUser,
  regenerateForUser,
  getCurrentSchedule,
  getScheduleHistory,
} = require('../services/scheduleService');

const generate = async (req, res, next) => {
  try {
    const result = await generateForUser(req.user._id);
    res.status(201).json({
      success: true,
      schedule: result.schedule,
      sessions: result.sessions,
      infeasibleTasks: result.infeasibleTasks,
      warnings: result.warnings,
      generationTimeMs: result.generationTimeMs,
    });
  } catch (err) {
    next(err);
  }
};

const regenerate = async (req, res, next) => {
  try {
    const result = await regenerateForUser(req.user._id);
    res.json({
      success: true,
      schedule: result.schedule,
      sessions: result.sessions,
      infeasibleTasks: result.infeasibleTasks,
      warnings: result.warnings,
      generationTimeMs: result.generationTimeMs,
    });
  } catch (err) {
    next(err);
  }
};

const getCurrent = async (req, res, next) => {
  try {
    const current = await getCurrentSchedule(req.user._id);
    res.json({
      success: true,
      schedule: current.schedule,
      sessions: current.sessions,
      warnings: current.warnings,
      infeasibleTasks: current.infeasibleTasks,
    });
  } catch (err) {
    next(err);
  }
};

const getHistory = async (req, res, next) => {
  try {
    const schedules = await getScheduleHistory(req.user._id);
    res.json({
      success: true,
      count: schedules.length,
      schedules,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  generate,
  regenerate,
  getCurrent,
  getHistory,
};
