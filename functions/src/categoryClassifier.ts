export type TransactionType = "EXPENSE" | "INCOME" | "REFUND" | "TRANSFER";

const CATEGORY_PATTERNS: Array<[string, RegExp]> = [
  [
    "Food & Dining",
    /\b(swiggy|zomato|mcdonalds|starbucks|dominos|pizza|kfc|burger|restaurant|cafe|eatclub|subway|blinkit|zepto|dunzo|food|court|mess|canteen|bites|bakery|tea|chai|coffee|hotel|dhaba|snacks|jigarthanda|sweets|tiffin|truck|track|kitchen|bhavan|beverage|juice|shawarma|biryani|parotta|dosa|idli|chats|samosa|mithai)\b/i,
  ],
  [
    "Groceries",
    /\b(grofers|bigbasket|dmart|spencer|supermarket|nature basket|reliance retail|kirana|provision|vegetables|fruits|dairy|milk|nandini|amul|heritage)\b/i,
  ],
  [
    "Travel & Fuel",
    /\b(uber|ola|rapido|makemytrip|goibibo|irctc|cleartrip|indigo|air india|fuel|petrol|hpcl|bpcl|ioc|shell|travels|transport|metro|toll|fastag)\b/i,
  ],
  [
    "Utilities & Bills",
    /\b(airtel|jio|vi|vodafone|bescom|electricity|billdesk|cred|recharge|dth|tata sky|gas|broadband|wifi|water board)\b/i,
  ],
  [
    "Entertainment",
    /\b(netflix|spotify|prime video|hotstar|pvr|inox|bookmyshow|youtube|playstation|steam|apple)\b/i,
  ],
  [
    "Health & Medical",
    /\b(apollo|pharmeasy|netmeds|1mg|practo|hospital|pharmacy|clinic|medplus|diagnostic|dental|doctor)\b/i,
  ],
  [
    "Investment",
    /\b(zerodha|groww|upstox|kuvera|coin|indmoney|angel|mutual fund|sip|etmoney|cleartax)\b/i,
  ],
  [
    "Education & Fees",
    /\b(ssn college|ssn university|college|university|school|academy|fees|tuition|institute|exam fee|admission|course)\b/i,
  ],
  [
    "Shopping",
    /\b(amazon|flipkart|myntra|zara|h&m|ajio|meesho|nykaa|reliancedigital|croma|tata cliq|ikea|decathlon|store|mart|retail|fashion|clothing)\b/i,
  ],
];

export function classifyCategory(
  merchant: string,
  description: string | undefined,
  type: TransactionType
): string {
  const combined = `${merchant || ""} ${description || ""}`.toLowerCase();

  if (type === "INCOME") {
    if (combined.includes("salary") || combined.includes("payroll") || combined.includes("wages")) {
      return "Salary & Income";
    }
    if (combined.includes("dividend") || combined.includes("interest")) {
      return "Investment Return";
    }
    return "Income";
  }

  if (type === "REFUND") return "Refund";
  if (type === "TRANSFER") return "Transfer";

  const target = `${merchant || ""} ${description || ""}`;
  for (const [category, pattern] of CATEGORY_PATTERNS) {
    if (pattern.test(target)) {
      return category;
    }
  }

  return "Other";
}
