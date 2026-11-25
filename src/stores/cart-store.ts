/**
 * Storefront cart (Zustand, localStorage-persisted) — replaces the legacy session cart
 * (darryldecode/cart). The legacy gift-card flow holds a single item (it `Cart::clear()`s on
 * each add), so this models one active gift-card item with its quantity, delivery options, and
 * the "accept discount / donate full price" flag. Price integrity is re-checked server-side at
 * pledge time (the server re-reads the gift card), so the stored price is display-only.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface CartItem {
  id: number;
  name: string;
  price: number;
  discount: number;
  image: string | null;
  type: string | null;
  variety: string;
  quantity: number;
  delivery_option: string;
  delivery_mode: string;
  /** 0 = use the card's discount; 1 = donate the full price (waive discount). */
  accept_discount: number;
}

interface CartState {
  item: CartItem | null;
  setItem: (item: CartItem) => void;
  setQuantity: (quantity: number) => void;
  setDelivery: (option: string, mode: string) => void;
  setAcceptDiscount: (accept: number) => void;
  clear: () => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      item: null,
      setItem: (item) => set({ item }),
      setQuantity: (quantity) =>
        set((s) =>
          s.item ? { item: { ...s.item, quantity: Math.max(1, quantity) } } : s,
        ),
      setDelivery: (delivery_option, delivery_mode) =>
        set((s) =>
          s.item ? { item: { ...s.item, delivery_option, delivery_mode } } : s,
        ),
      setAcceptDiscount: (accept_discount) =>
        set((s) => (s.item ? { item: { ...s.item, accept_discount } } : s)),
      clear: () => set({ item: null }),
    }),
    { name: "ss-cart" },
  ),
);
