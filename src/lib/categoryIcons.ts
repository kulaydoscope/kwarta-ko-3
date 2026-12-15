import {
  Banknote,
  BookOpen,
  Briefcase,
  Car,
  Coffee,
  Coins,
  CreditCard,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Plane,
  Receipt,
  Repeat,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tag,
  Utensils,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { CategoryRecord } from '../types/finance.ts';

export const CATEGORY_ICON_MAP = {
  utensils: Utensils,
  car: Car,
  'shopping-bag': ShoppingBag,
  receipt: Receipt,
  film: Film,
  'heart-pulse': HeartPulse,
  repeat: Repeat,
  'shopping-cart': ShoppingCart,
  tag: Tag,
  briefcase: Briefcase,
  wallet: Wallet,
  laptop: Laptop,
  gift: Gift,
  coins: Coins,
  home: Home,
  smartphone: Smartphone,
  'book-open': BookOpen,
  coffee: Coffee,
  shield: Shield,
  'credit-card': CreditCard,
  wrench: Wrench,
  plane: Plane,
  'graduation-cap': GraduationCap,
  banknote: Banknote,
  landmark: Landmark,
} as const satisfies Record<string, LucideIcon>;

export type CategoryIconKey = keyof typeof CATEGORY_ICON_MAP;

export const SELECTABLE_CATEGORY_ICONS: Array<{ key: CategoryIconKey; label: string }> = [
  { key: 'tag', label: 'General Tag' },
  { key: 'utensils', label: 'Food & Dining' },
  { key: 'coffee', label: 'Cafe & Drinks' },
  { key: 'car', label: 'Transport' },
  { key: 'shopping-bag', label: 'Shopping' },
  { key: 'shopping-cart', label: 'Groceries' },
  { key: 'receipt', label: 'Bills & Fees' },
  { key: 'home', label: 'Home & Rent' },
  { key: 'smartphone', label: 'Mobile & Load' },
  { key: 'film', label: 'Entertainment' },
  { key: 'heart-pulse', label: 'Health' },
  { key: 'repeat', label: 'Subscriptions' },
  { key: 'briefcase', label: 'Salary & Work' },
  { key: 'laptop', label: 'Freelance & Tech' },
  { key: 'wallet', label: 'Allowance' },
  { key: 'coins', label: 'Bonus & Cash' },
  { key: 'gift', label: 'Gifts' },
  { key: 'book-open', label: 'Education' },
  { key: 'graduation-cap', label: 'School' },
  { key: 'plane', label: 'Travel' },
  { key: 'wrench', label: 'Maintenance' },
  { key: 'shield', label: 'Insurance' },
  { key: 'credit-card', label: 'Financing' },
  { key: 'banknote', label: 'Cash' },
  { key: 'landmark', label: 'Bank' },
];

export const SUBTLE_CATEGORY_COLORS = [
  '#00A651',
  '#0F766E',
  '#2563EB',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#0891B2',
  '#475569',
] as const;

export const DEFAULT_CATEGORY_STYLES: Record<string, { icon: CategoryIconKey; color: string }> = {
  'Food & Dining': { icon: 'utensils', color: '#D97706' },
  Transportation: { icon: 'car', color: '#2563EB' },
  Shopping: { icon: 'shopping-bag', color: '#7C3AED' },
  'Bills & Utilities': { icon: 'receipt', color: '#DC2626' },
  Entertainment: { icon: 'film', color: '#0891B2' },
  'Health & Wellness': { icon: 'heart-pulse', color: '#059669' },
  Subscriptions: { icon: 'repeat', color: '#4F46E5' },
  Groceries: { icon: 'shopping-cart', color: '#00A651' },
  'Interest & Fees': { icon: 'credit-card', color: '#B45309' },
  Other: { icon: 'tag', color: '#475569' },
  'Monthly Salary': { icon: 'briefcase', color: '#00A651' },
  Allowance: { icon: 'wallet', color: '#0F766E' },
  'Freelance Income': { icon: 'laptop', color: '#2563EB' },
  Bonus: { icon: 'gift', color: '#D97706' },
  'Other Income': { icon: 'coins', color: '#475569' },
};

export function getCategoryVisual(
  categoryName: string,
  categories: CategoryRecord[] = []
): { Icon: LucideIcon; iconKey: CategoryIconKey; color: string } {
  const match = categories.find((c) => c.name.toLowerCase() === categoryName.toLowerCase());
  const fallback = DEFAULT_CATEGORY_STYLES[categoryName];
  const rawIcon = (match?.icon || fallback?.icon || 'tag') as CategoryIconKey;
  const iconKey: CategoryIconKey = rawIcon in CATEGORY_ICON_MAP ? rawIcon : 'tag';
  const color = match?.color || fallback?.color || '#475569';
  return {
    Icon: CATEGORY_ICON_MAP[iconKey],
    iconKey,
    color,
  };
}
