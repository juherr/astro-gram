import { defineCollection } from 'astro:content';
import { gramLoader } from 'astro-gram/loader';

const recipes = defineCollection({
  loader: gramLoader({ base: './src/content/recipes', locale: 'fr' }),
});

export const collections = { recipes };
