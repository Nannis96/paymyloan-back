import { negotiateQuote } from "@/controllers/loanQuotes.controller";
import { handleRouteError } from "@/errors/errorHandler";
import { apiError, apiSuccess } from "@/lib/apiResponse";

type RouteContext = { params: Promise<{ id: string; quoteId: string }> };

// POST /api/borrowers/me/loan-requests/:id/quotes/:quoteId/negotiate — el
// Deudor propone sus condiciones; abre la negociación.
export async function POST(request: Request, { params }: RouteContext) {
  const { id, quoteId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("Invalid JSON in request body", 400, "INVALID_JSON");
  }

  try {
    const result = await negotiateQuote(request, id, quoteId, body);
    return apiSuccess(result, 201);
  } catch (error) {
    return handleRouteError(error, request);
  }
}
