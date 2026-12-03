/** Ответы сервера (docs/api.md). */

export type MealPlan = 'none' | 'breakfast' | 'half_board' | 'all_inclusive';
export type PaymentMethod = 'card' | 'kaspi' | 'apple_pay' | 'google_pay';
export type Availability = 'available' | 'sold_out' | 'expired' | 'withdrawn';
export type OrderStatus =
  | 'created'
  | 'payment_failed'
  | 'awaiting_operator'
  | 'confirmed'
  | 'rejected'
  | 'expired'
  | 'cancelled_by_operator'
  | 'cancelled_by_buyer'
  | 'completed';

export interface Destination {
  country: string | null;
  resort: string | null;
}

export interface OperatorBrief {
  id: string;
  name: string;
  ratingAvg: number | null;
  reviewsCount: number;
  toursSold: number;
  isNew: boolean;
  verified: boolean;
}

export interface OperatorPublic extends OperatorBrief {
  onPlatformSince: string | null;
  cancelRate: number;
  responseTimeMedianSec: number | null;
}

export interface TourCard {
  id: string;
  photoUrl: string | null;
  destination: Destination | null;
  departureCity: { id: string; name: string } | null;
  nights: number | null;
  departureDate: string | null;
  returnDate: string | null;
  mealPlan: MealPlan | null;
  hotelStars: number | null;
  buyerPriceKzt: number;
  seatsLeft: number | null;
  lowSeats: boolean;
  offerValidUntil: string | null;
  isFavorite: boolean;
  operator: OperatorBrief;
}

export interface TourDetails extends Omit<TourCard, 'operator'> {
  photos: string[];
  hotelName: string | null;
  included: string[];
  includedCustom: string | null;
  description: string | null;
  availability: Availability;
  operator: OperatorPublic;
}

export interface FavoriteTour extends TourCard {
  availability: Availability;
  priceWhenAddedKzt: number;
  priceDropKzt: number;
}

export interface City {
  id: string;
  code: string;
  name: string;
  isFeatured: boolean;
}

export interface Me {
  id: string;
  phone: string | null;
  name: string | null;
  language: 'kz' | 'ru' | 'en';
  homeCity: { id: string; name: string } | null;
  tripsCount: number;
  favoritesCount: number;
  operator: { id: string; companyName: string; status: string } | null;
}

export interface Order {
  id: string;
  number: number;
  status: OrderStatus;
  travelersCount: number;
  tour: {
    id: string;
    destination: Destination | null;
    departureDate: string | null;
    returnDate: string | null;
    nights: number | null;
    mealPlan: MealPlan | null;
    hotelStars: number | null;
    photoUrl: string | null;
  };
  operatorDeadlineAt: string | null;
  paymentDeadlineAt: string;
  confirmedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  totalKzt: number;
  buyerPriceKzt: number;
  paymentMethod: PaymentMethod;
  firstTravelerName: string;
  operator: { id: string; name: string };
  canReview: boolean;
}

export interface ChatSummary {
  id: string;
  kind: 'buyer_operator' | 'support';
  peer: { kind: 'operator' | 'support' | 'buyer'; id?: string; name?: string; ratingAvg?: number | null; verified?: boolean };
  context:
    | { type: 'order'; orderId: string; number: number; status: OrderStatus; travelersCount: number; totalKzt: number; destination: Destination | null; departureDate: string | null; returnDate: string | null }
    | { type: 'tour'; tourId: string; destination: Destination | null; departureDate: string | null; returnDate: string | null }
    | null;
  lastMessage: { text: string | null; mine: boolean; hasAttachments: boolean; sentAt: string } | null;
  unreadCount: number;
  lastMessageAt: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  sender: 'buyer' | 'operator' | 'support' | 'system';
  mine?: boolean;
  text: string | null;
  systemEvent: string | null;
  attachments: { fileId: string; url: string; mime: string; sizeBytes: number }[];
  sentAt: string;
}

export interface Review {
  id: string;
  authorName: string;
  rating: number;
  tags: string[];
  text: string | null;
  destination: Destination | null;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  nextCursor?: string | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: any };
}

// ─── Кабинет оператора ─────────────────────────────────────────────

export type TourStatus = 'draft' | 'moderation' | 'changes_requested' | 'on_sale' | 'sold_out' | 'expired' | 'withdrawn';
export type DocumentKind = 'registration' | 'license' | 'insurance' | 'bank_details';
export type OperatorStatus = 'draft' | 'pending_review' | 'approved' | 'rejected' | 'suspended';

export interface OperatorAccount {
  id: string;
  companyName: string;
  bin: string;
  status: OperatorStatus;
  rejectionReason: string | null;
  approvedAt: string | null;
  insuranceValidUntil: string | null;
  documents: { kind: DocumentKind; status: 'approved' | 'uploaded' | 'rejected' | 'missing'; fileUrl: string | null; validUntil: string | null; rejectionReason: string | null }[];
  documentsUploaded: number;
  stats: { ratingAvg: number | null; reviewsCount: number; toursSold: number; cancelRate: number; responseTimeMedianSec: number | null };
  warnings: ('insurance_expired' | 'insurance_expiring')[];
}

export interface OperatorTour extends TourCard {
  status: TourStatus;
  moderationComment: string | null;
  photos: { fileId: string; url: string }[];
  destinationId: string | null;
  departureCityId: string | null;
  hotelName: string | null;
  included: string[];
  includedCustom: string | null;
  description: string | null;
  operatorPriceKzt: number | null;
  seatsTotal: number | null;
  seatsSold: number;
  viewsCount: number;
  publishedAt: string | null;
}

export interface OperatorOrder {
  id: string;
  number: number;
  status: OrderStatus;
  travelersCount: number;
  tour: Order['tour'];
  operatorDeadlineAt: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  operatorAmountKzt: number;
  operatorPriceKzt: number;
  buyer: { id: string; name: string };
  firstTravelerName: string | null;
}

export interface PayoutItem {
  id: string;
  orderId: string;
  orderNumber: number;
  destination: Destination | null;
  travelersCount: number;
  amountKzt: number;
  status: 'pending' | 'sent' | 'paid' | 'on_hold' | 'failed' | 'clawed_back';
  paidAt: string | null;
  createdAt: string;
}

export interface DestinationOption {
  id: string;
  country: string | null;
  resort: string | null;
}
