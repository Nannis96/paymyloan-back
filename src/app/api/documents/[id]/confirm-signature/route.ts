import { confirmDocumentSigned } from "@/controllers/documents.controller";
import { handleRouteError } from "@/errors/errorHandler";
import { apiSuccess } from "@/lib/apiResponse";

type RouteContext = { params: Promise<{ id: string }> };

// POST /api/documents/:id/confirm-signature — el Lender da por firmado el archivo y lo bloquea.
export async function POST(request: Request, { params }: RouteContext) {
  const { id } = await params;
  try {
    return apiSuccess(await confirmDocumentSigned(request, id, await request.json().catch(() => null)));
  } catch (error) {
    return handleRouteError(error, request);
  }
}
