const { ZodError } = require('zod');

function formatZodErrors(error) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || '(root)',
    message: issue.message,
    code: issue.code,
  }));
}

function validate(schemas = {}) {
  return (req, res, next) => {
    try {
      if (schemas.params) req.params = schemas.params.parse(req.params);
      if (schemas.query) req.query = schemas.query.parse(req.query);
      if (schemas.body) req.body = schemas.body.parse(req.body);
      return next();
    } catch (err) {
      if (err instanceof ZodError) {
        return res.status(400).json({
          error: 'Validation failed',
          details: formatZodErrors(err),
        });
      }
      return next(err);
    }
  };
}

const validateBody = (schema) => validate({ body: schema });
const validateQuery = (schema) => validate({ query: schema });
const validateParams = (schema) => validate({ params: schema });

module.exports = {
  formatZodErrors,
  validate,
  validateBody,
  validateQuery,
  validateParams,
};
