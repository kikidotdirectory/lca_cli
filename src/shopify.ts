const apiVersion = "2026-10";

let cachedToken: { value: string; expiresAt: number } | undefined;

function getShop(): string {
	const shop = process.env.SHOPIFY_SHOP; // e.g. "my-dev-store.myshopify.com"
	if (!shop) throw new Error("Please set SHOPIFY_SHOP in .env");
	return shop;
}

// client credentials grant: only works for stores in the same org as the app
async function getAccessToken(): Promise<string> {
	if (cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.value;

	const clientId = process.env.SHOPIFY_CLIENT_ID;
	const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
	if (!clientId || !clientSecret) throw new Error("Please set SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in .env");

	const response = await fetch(`https://${getShop()}/admin/oauth/access_token`, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "client_credentials",
			client_id: clientId,
			client_secret: clientSecret,
		}),
	});
	if (!response.ok) throw new Error(`Token request failed: ${response.status} ${await response.text()}`);

	const json = await response.json() as { access_token: string; expires_in: number };
	// tokens last 24h; refresh a minute early
	cachedToken = { value: json.access_token, expiresAt: Date.now() + (json.expires_in - 60) * 1000 };
	return cachedToken.value;
}

export async function runQuery(query: string, variables = {}): Promise<any> {
	const response = await fetch(`https://${getShop()}/admin/api/${apiVersion}/graphql.json`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Shopify-Access-Token": await getAccessToken(),
		},
		body: JSON.stringify({ query, variables }),
	});
	const json = await response.json() as any;
	if (json.errors) throw new Error(JSON.stringify(json.errors));
	return json;
}
