import { defineCollection } from 'astro:content';
import { gramLoader, gramSchema } from 'astro-gram/loader';

const recipes = defineCollection({
  loader: gramLoader({ base: './src/content/recipes', locale: 'fr' }),
  // Resolves the `image` frontmatter key through Astro's image pipeline.
  schema: gramSchema,
});

export const collections = { recipes };
