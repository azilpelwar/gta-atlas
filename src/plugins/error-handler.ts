import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError, errorBody } from '../lib/errors.js';

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send(errorBody(err.code, err.message, err.details));
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      const details = err.validation.map((v) => ({
        field: [err.validationContext, ...String(v.instancePath ?? '').split('/').filter(Boolean)].join('.'),
        message: v.message,
      }));
      const first = details[0];
      return reply
        .status(400)
        .send(errorBody('VALIDATION_ERROR', first ? `${first.field}: ${first.message}` : 'Invalid request', details));
    }
    if (err.statusCode === 429) {
      return reply.status(429).send(errorBody('RATE_LIMITED', 'Too many requests. Try again shortly.'));
    }
    if (err.code === 'FST_ERR_CTP_INVALID_JSON_BODY' || err.code === 'FST_ERR_CTP_EMPTY_JSON_BODY' || (err.statusCode === 400 && err.code?.startsWith('FST_'))) {
      return reply.status(400).send(errorBody('VALIDATION_ERROR', 'Malformed request body'));
    }
    if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.status(413).send(errorBody('VALIDATION_ERROR', 'Request body too large'));
    }
    if (err.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      return reply.status(415).send(errorBody('VALIDATION_ERROR', 'Unsupported content type'));
    }
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send(errorBody('INTERNAL', 'Something went wrong'));
  });

  app.setNotFoundHandler((_req, reply) => {
    reply.status(404).send(errorBody('NOT_FOUND', 'Route not found'));
  });
}
