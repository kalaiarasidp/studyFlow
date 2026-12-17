/**
 * Pure feasibility checker for the StudyFlow EDF scheduler.
 * Evaluates unallocated task minutes and produces shortfall records and warnings.
 */

/**
 * Inspect remaining unallocated minutes per task after scheduling and report
 * infeasible tasks and human-readable warnings.
 *
 * @param {Object} params
 * @param {Array<Object>} params.tasks - Candidate incomplete tasks
 * @param {Map<string, number>} params.remainingByTask - Remaining unscheduled minutes keyed by task ID string
 * @param {Array<Object>} [params.availability=[]] - User availability windows
 * @param {Date} [params.now=new Date()] - Reference timestamp
 * @returns {{
 *   isFeasible: boolean,
 *   infeasibleTasks: Array<{ taskId: string, shortfallMinutes: number }>,
 *   warnings: string[]
 * }}
 */
function checkFeasibility({
  tasks = [],
  remainingByTask,
  availability = [],
  now = new Date(),
}) {
  const infeasibleTasks = [];
  const warnings = [];
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();

  const activeTasks = tasks.filter((task) => task.status !== 'completed');

  if ((!availability || availability.length === 0) && activeTasks.length > 0) {
    warnings.push(
      'No weekly availability windows are configured. Add study availability so tasks can be scheduled.'
    );
  }

  for (const task of activeTasks) {
    const taskId = String(task._id ?? task.id);
    const shortfall = remainingByTask.get(taskId) ?? 0;

    if (shortfall > 0) {
      infeasibleTasks.push({
        taskId,
        shortfallMinutes: shortfall,
      });

      const deadlineMs = new Date(task.deadline).getTime();
      const label = task.title ? `"${task.title}"` : taskId;

      if (deadlineMs <= nowMs) {
        warnings.push(
          `Task ${label} is past its deadline (${shortfall} min remaining unscheduled).`
        );
      } else {
        warnings.push(
          `Task ${label} could not be fully scheduled before its deadline (${shortfall} min short).`
        );
      }
    }
  }

  return {
    isFeasible: infeasibleTasks.length === 0,
    infeasibleTasks,
    warnings,
  };
}

module.exports = {
  checkFeasibility,
};
