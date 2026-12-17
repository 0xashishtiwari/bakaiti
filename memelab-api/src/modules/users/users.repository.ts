import { Prisma, type User } from '@prisma/client';
import type { CreateUserData, UpdateUserData, UserRecord, UserRepository } from '../../types/domain';
import { UniqueConstraintError } from '../../utils/errors';

export function toUserRecord(user: User): UserRecord {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    passwordHash: user.passwordHash,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaClientLike) {}

  async create(data: CreateUserData): Promise<UserRecord> {
    try {
      const user = await this.prisma.user.create({
        data: {
          username: data.username,
          email: data.email,
          passwordHash: data.passwordHash,
          displayName: data.displayName,
          avatarUrl: data.avatarUrl ?? null,
          bio: data.bio ?? null,
        },
      });
      return toUserRecord(user);
    } catch (err) {
      if (isUniqueViolation(err)) throw new UniqueConstraintError();
      throw err;
    }
  }

  async findById(id: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    return user ? toUserRecord(user) : null;
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { username } });
    return user ? toUserRecord(user) : null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    return user ? toUserRecord(user) : null;
  }

  async update(id: string, data: UpdateUserData): Promise<UserRecord> {
    try {
      const user = await this.prisma.user.update({
        where: { id },
        data: {
          ...(data.username !== undefined ? { username: data.username } : {}),
          ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
          ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
          ...(data.bio !== undefined ? { bio: data.bio } : {}),
        },
      });
      return toUserRecord(user);
    } catch (err) {
      if (isUniqueViolation(err)) throw new UniqueConstraintError();
      throw err;
    }
  }
}

type PrismaClientLike = Pick<
  import('@prisma/client').PrismaClient,
  'user'
>;
