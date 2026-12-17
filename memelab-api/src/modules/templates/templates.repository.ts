import type { Prisma, PrismaClient, Template } from '@prisma/client';
import type {
  ListTemplatesArgs,
  TemplateRecord,
  TemplateRepository,
} from '../../types/domain';

function toTemplateRecord(template: Template): TemplateRecord {
  return {
    id: template.id,
    name: template.name,
    imageUrl: template.imageUrl,
    imagePublicId: template.imagePublicId,
    category: template.category,
    isActive: template.isActive,
    source: template.source,
    sourceUrl: template.sourceUrl,
    attribution: template.attribution,
    region: template.region,
    trendDate: template.trendDate,
    trendScore: template.trendScore,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Section filters/orderings for the gallery. Unknown sections fall back to name order. */
function sectionQuery(
  section: string | undefined,
  now: Date,
): { where: Prisma.TemplateWhereInput; orderBy: Prisma.TemplateOrderByWithRelationInput[] } {
  const byScore = [
    { trendScore: { sort: 'desc', nulls: 'last' } as const },
    { trendDate: { sort: 'desc', nulls: 'last' } as const },
    { createdAt: 'desc' as const },
  ] as Prisma.TemplateOrderByWithRelationInput[];
  switch (section) {
    case 'trending':
      return {
        where: { trendDate: { gte: new Date(now.getTime() - 30 * DAY_MS) } },
        orderBy: byScore,
      };
    case 'new':
      return {
        where: { createdAt: { gte: new Date(now.getTime() - 7 * DAY_MS) } },
        orderBy: [{ createdAt: 'desc' }, { name: 'asc' }] as Prisma.TemplateOrderByWithRelationInput[],
      };
    case 'india':
      return { where: { region: 'IN' }, orderBy: byScore };
    case 'global':
      return { where: { region: 'GLOBAL' }, orderBy: byScore };
    case 'classic':
      return {
        where: {
          OR: [{ trendDate: null }, { trendDate: { lt: new Date(now.getTime() - 90 * DAY_MS) } }],
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }] as Prisma.TemplateOrderByWithRelationInput[],
      };
    default:
      return {
        where: {},
        orderBy: [{ name: 'asc' }, { id: 'asc' }] as Prisma.TemplateOrderByWithRelationInput[],
      };
  }
}

export class PrismaTemplateRepository implements TemplateRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(
    args: ListTemplatesArgs,
  ): Promise<{ templates: TemplateRecord[]; total: number }> {
    const { where: sectionWhere, orderBy } = sectionQuery(args.section, new Date());
    const where: Prisma.TemplateWhereInput = {
      isActive: true,
      ...sectionWhere,
      ...(args.category ? { category: args.category } : {}),
      ...(args.search
        ? { name: { contains: args.search, mode: 'insensitive' as const } }
        : {}),
    };
    const [templates, total] = await Promise.all([
      this.prisma.template.findMany({
        where,
        orderBy,
        skip: (args.page - 1) * args.limit,
        take: args.limit,
      }),
      this.prisma.template.count({ where }),
    ]);
    return { templates: templates.map(toTemplateRecord), total };
  }

  async findById(id: string): Promise<TemplateRecord | null> {
    const template = await this.prisma.template.findUnique({ where: { id } });
    return template ? toTemplateRecord(template) : null;
  }

  async listCategories(): Promise<string[]> {
    const rows = await this.prisma.template.groupBy({
      by: ['category'],
      where: { isActive: true },
      orderBy: { category: 'asc' },
    });
    return rows.map((row) => row.category);
  }
}
