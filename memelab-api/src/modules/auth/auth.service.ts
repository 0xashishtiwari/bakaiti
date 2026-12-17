import bcrypt from 'bcryptjs';
import type { AppConfig } from '../../config/env';
import {
  toPublicUser,
  type PublicUser,
  type UserRepository,
} from '../../types/domain';
import {
  ConflictError,
  UnauthorizedError,
  UniqueConstraintError,
} from '../../utils/errors';
import { signToken } from '../../utils/token';
import type { LoginInput, RegisterInput } from './auth.schema';

export interface AuthResult {
  user: PublicUser;
  token: string;
}

export class AuthService {
  private dummyHashPromise: Promise<string> | null = null;

  constructor(
    private readonly users: UserRepository,
    private readonly config: AppConfig,
  ) {}

  async register(input: RegisterInput): Promise<AuthResult> {
    const existingEmail = await this.users.findByEmail(input.email);
    if (existingEmail) {
      throw new ConflictError('Email already registered');
    }
    const existingUsername = await this.users.findByUsername(input.username);
    if (existingUsername) {
      throw new ConflictError('Username already taken');
    }

    const passwordHash = await bcrypt.hash(input.password, this.config.bcryptRounds);
    let user;
    try {
      user = await this.users.create({
        username: input.username,
        email: input.email,
        passwordHash,
        displayName: input.displayName ?? input.username,
      });
    } catch (err) {
      if (err instanceof UniqueConstraintError) {
        throw new ConflictError('Email or username already exists');
      }
      throw err;
    }

    return { user: toPublicUser(user, this.config.adminEmails), token: signToken({ id: user.id, username: user.username }, this.config) };
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const user = await this.users.findByEmail(input.email);
    // Always run a bcrypt comparison (against a dummy hash when the
    // account does not exist) to avoid leaking account existence
    // through response timing.
    const hash = user?.passwordHash ?? (await this.dummyHash());
    const valid = await bcrypt.compare(input.password, hash);
    if (!user || !valid) {
      throw new UnauthorizedError('Invalid email or password');
    }
    return { user: toPublicUser(user, this.config.adminEmails), token: signToken({ id: user.id, username: user.username }, this.config) };
  }

  async getMe(userId: string): Promise<PublicUser> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw new UnauthorizedError('Authentication required');
    }
    return toPublicUser(user, this.config.adminEmails);
  }

  private async dummyHash(): Promise<string> {
    this.dummyHashPromise ??= bcrypt.hash('unused-dummy-password-for-timing', this.config.bcryptRounds);
    return this.dummyHashPromise;
  }
}
