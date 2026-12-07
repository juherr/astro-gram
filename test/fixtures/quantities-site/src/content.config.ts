import { defineCollection } from 'astro:content';
import { gramLoader } from 'astro-gram/loader';

export const collections = {
  recipes: defineCollection({ loader: gramLoader({ base: './src/content/recipes', locale: 'fr' }) }),
};
