"use client";

/**
 * Gift-card detail + add-to-cart (legacy `card_detail` + `addToCart`). Quantity spinner +
 * delivery option/mode, then "Add to cart" stores the single item in the cart store and routes
 * to checkout.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Minus, Plus, ShoppingCart } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { formatCurrency } from "@/lib/format";
import { discountedPrice, money } from "@/lib/pricing";
import { useCartStore } from "@/stores/cart-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FormSelect } from "@/shared/ui/form-select";

import type { GiftCardItem } from "../types";

const DELIVERY_OPTIONS = [
  { value: "send-as-gift", label: "Send as a gift" },
  { value: "buy-for-self", label: "Buy for myself" },
];
const DELIVERY_MODES = [
  { value: "email", label: "Email" },
  { value: "sms", label: "SMS" },
  { value: "both", label: "Email & SMS" },
];

export function CardDetailView({ card }: { card: GiftCardItem }) {
  const router = useRouter();
  const setItem = useCartStore((s) => s.setItem);
  const [quantity, setQuantity] = useState(1);
  const [deliveryOption, setDeliveryOption] = useState("send-as-gift");
  const [deliveryMode, setDeliveryMode] = useState("email");

  const total = money(discountedPrice(card.price, card.discount, quantity));

  const addToCart = () => {
    setItem({
      id: card.id,
      name: card.name,
      price: card.price,
      discount: card.discount,
      image: card.image,
      type: card.type,
      variety: card.variety,
      quantity,
      delivery_option: deliveryOption,
      delivery_mode: deliveryMode,
      accept_discount: 0,
    });
    router.push(ROUTES.public.checkout);
  };

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div className="overflow-hidden rounded-card-sm border bg-muted">
        {card.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={card.image_url}
            alt={card.name}
            loading="lazy"
            decoding="async"
            className="aspect-square w-full object-cover"
          />
        ) : (
          <div className="flex aspect-square items-center justify-center text-muted-foreground">
            {card.name}
          </div>
        )}
      </div>

      <div className="space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">{card.name}</h1>
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold">
              {formatCurrency(card.price)}
            </span>
            {card.discount > 0 ? (
              <Badge variant="secondary">{card.discount}% off</Badge>
            ) : null}
          </div>
        </div>

        {card.description ? (
          <p className="text-sm whitespace-pre-wrap text-muted-foreground">
            {card.description}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <Label>Quantity</Label>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
            >
              <Minus className="size-4" />
            </Button>
            <span className="w-10 text-center font-medium">{quantity}</span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9"
              onClick={() => setQuantity((q) => q + 1)}
            >
              <Plus className="size-4" />
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Delivery</Label>
            <FormSelect
              value={deliveryOption}
              onChange={setDeliveryOption}
              options={DELIVERY_OPTIONS}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Send via</Label>
            <FormSelect
              value={deliveryMode}
              onChange={setDeliveryMode}
              options={DELIVERY_MODES}
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t pt-4">
          <div>
            <div className="text-xs text-muted-foreground">
              Subtotal ({card.discount > 0 ? "after discount" : "no discount"})
            </div>
            <div className="text-lg font-semibold">{formatCurrency(total)}</div>
          </div>
          <Button onClick={addToCart}>
            <ShoppingCart className="size-4" /> Add to cart
          </Button>
        </div>
      </div>
    </div>
  );
}
