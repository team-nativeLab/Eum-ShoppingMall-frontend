import type { Category } from '@eum/api/types';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CategoryBar, MobileCategoryGrid } from './category-bar';

const categories: Category[] = [
  {
    id: 'general-category',
    slug: 'safety/gear',
    name: '개인보호장비',
    parentId: null,
    description: null,
    iconKey: null,
  },
  {
    id: 'general-child',
    slug: 'safety/helmet',
    name: '안전모',
    parentId: 'general-category',
    description: null,
    iconKey: null,
  },
];

describe('category shortcuts', () => {
  it.each([
    ['desktop', CategoryBar],
    ['mobile', MobileCategoryGrid],
  ] as const)('renders API category icons and fallbacks on %s', (_layout, CategoryShortcuts) => {
    const iconCases = [
      ['hard-hat', 'hard-hat'],
      ['hand', 'hand'],
      ['glasses', 'glasses'],
      ['wind', 'wind'],
      ['footprints', 'footprints'],
      ['ear', 'ear'],
      ['unknown', 'package'],
      ['constructor', 'package'],
      [null, 'package'],
    ];
    const iconCategories: Category[] = iconCases.map(([iconKey], index) => ({
      id: String(index),
      slug: `category-${index}`,
      name: `카테고리 ${index}`,
      parentId: null,
      description: null,
      iconKey: iconKey ?? null,
    }));

    render(<CategoryShortcuts categories={iconCategories} />);

    iconCases.forEach(([, expectedIcon], index) => {
      const categoryLink = screen.getByRole('link', { name: `카테고리 ${index}` });
      expect(categoryLink.querySelector('svg')).toHaveClass(`lucide-${expectedIcon}`);
    });
  });

  it('links the desktop category tile to its product list', () => {
    render(<CategoryBar categories={categories} />);

    const categoryNavigation = screen.getByRole('navigation', { name: '상품 카테고리' });
    expect(within(categoryNavigation).getByRole('link', { name: '개인보호장비' })).toHaveAttribute(
      'href',
      '/category/safety%2Fgear',
    );
  });

  it('links the mobile category tile to its product list', () => {
    render(<MobileCategoryGrid categories={categories} />);

    const categoryNavigation = screen.getByRole('navigation', { name: '상품 카테고리' });

    expect(within(categoryNavigation).getByRole('link', { name: '개인보호장비' })).toHaveAttribute(
      'href',
      '/category/safety%2Fgear',
    );
  });

  it('lets long mobile category labels wrap without a fixed tile or row height', () => {
    const longLabel = '산업현장용개인보호안전장비및특수작업보호용품';
    const longCategories: Category[] = [
      {
        id: 'long-category',
        slug: 'long-category',
        name: longLabel,
        parentId: null,
        description: null,
        iconKey: null,
      },
    ];

    render(<MobileCategoryGrid categories={longCategories} />);

    const categoryLink = screen.getByRole('link', { name: longLabel });
    const categoryRow = categoryLink.closest('li');
    const categoryLabel = categoryLink.querySelector('span');

    expect(categoryLink).toHaveClass('min-h-84');
    expect(categoryLink).not.toHaveClass('h-84');
    expect(categoryRow).toHaveClass('min-h-96');
    expect(categoryRow).not.toHaveClass('h-96');
    expect(categoryLabel).not.toHaveClass('truncate');
    expect(categoryLabel).toHaveTextContent(longLabel);
  });

  it('does not add a 전체보기 tile to the desktop bar', () => {
    render(<CategoryBar categories={categories} />);

    const categoryNavigation = screen.getByRole('navigation', { name: '상품 카테고리' });
    expect(within(categoryNavigation).queryByRole('link', { name: '전체보기' })).toBeNull();
    expect(within(categoryNavigation).getAllByRole('link')).toHaveLength(1);
  });

  it('does not add a 전체보기 tile to the mobile grid and shows one tile per top-level category', () => {
    render(<MobileCategoryGrid categories={categories} />);

    const categoryNavigation = screen.getByRole('navigation', { name: '상품 카테고리' });
    expect(within(categoryNavigation).queryByRole('link', { name: '전체보기' })).toBeNull();
    expect(within(categoryNavigation).getAllByRole('link')).toHaveLength(1);
  });
});
