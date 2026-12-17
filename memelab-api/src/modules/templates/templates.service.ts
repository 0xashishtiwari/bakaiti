import type { TemplateRepository } from '../../types/domain';
import { NotFoundError } from '../../utils/errors';
import type { ListTemplatesInput } from './templates.schema';

export class TemplatesService {
  constructor(private readonly templates: TemplateRepository) {}

  async list(input: ListTemplatesInput) {
    const { templates, total } = await this.templates.list({
      search: input.search,
      category: input.category,
      section: input.section,
      page: input.page,
      limit: input.limit,
    });
    return {
      templates,
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / input.limit)),
    };
  }

  async getById(id: string) {
    const template = await this.templates.findById(id);
    if (!template || !template.isActive) {
      throw new NotFoundError('Template not found');
    }
    return template;
  }

  async listCategories(): Promise<string[]> {
    return this.templates.listCategories();
  }
}
