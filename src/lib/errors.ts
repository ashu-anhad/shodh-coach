/** An error the caller can act on. The browser services and the server routes share this shape: { code, message } with an HTTP status. */
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
