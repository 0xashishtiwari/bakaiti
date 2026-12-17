import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../../config/env';
import { clearAuthCookie, setAuthCookie } from '../../utils/cookies';
import { UnauthorizedError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import { body } from '../../middlewares/validate';
import type { LoginInput, RegisterInput } from './auth.schema';
import type { AuthService } from './auth.service';

export class AuthController {
  constructor(
    private readonly service: AuthService,
    private readonly config: AppConfig,
  ) {}

  register: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.register(body<RegisterInput>(req));
      setAuthCookie(res, result.token, this.config);
      return sendSuccess(res, 201, 'Registration successful', { user: result.user });
    } catch (err) {
      return next(err);
    }
  };

  login: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.login(body<LoginInput>(req));
      setAuthCookie(res, result.token, this.config);
      return sendSuccess(res, 200, 'Login successful', { user: result.user });
    } catch (err) {
      return next(err);
    }
  };

  logout: RequestHandler = (_req: Request, res: Response) => {
    clearAuthCookie(res, this.config);
    return sendSuccess(res, 200, 'Logged out successfully', {});
  };

  me: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new UnauthorizedError('Authentication required');
      const user = await this.service.getMe(req.user.id);
      return sendSuccess(res, 200, 'Profile retrieved successfully', { user });
    } catch (err) {
      return next(err);
    }
  };
}
