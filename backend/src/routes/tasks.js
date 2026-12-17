const { Router } = require('express');
const { protect } = require('../middleware/auth');
const {
  createTask,  createRules,
  getTasks,    listRules,
  getTask,
  updateTask,  updateRules,
  deleteTask,
} = require('../controllers/taskController');

const router = Router();

router.use(protect); // every task route requires authentication

router.route('/')
  .post(createRules, createTask)
  .get(listRules,    getTasks);

router.route('/:id')
  .get(getTask)
  .put(updateRules, updateTask)
  .delete(deleteTask);

module.exports = router;
