// User persistence is shared with the users module; the auth module
// depends on the UserRepository contract from src/types/domain.ts.
// The Prisma implementation lives in modules/users/users.repository.ts.
export { PrismaUserRepository } from '../users/users.repository';
export type { UserRepository } from '../../types/domain';
