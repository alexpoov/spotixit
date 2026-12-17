// server/src/httpError.js
// An error that carries an HTTP status. Thrown anywhere in the code, caught by
// the error handler in app.js, which answers with { error: message }.

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
