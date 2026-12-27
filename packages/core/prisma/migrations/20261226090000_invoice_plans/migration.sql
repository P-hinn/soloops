CREATE TABLE "InvoicePlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "clientId" TEXT NOT NULL REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "months" INTEGER NOT NULL,
    "anchorDay" INTEGER NOT NULL,
    "nextOn" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX "InvoicePlan_active_nextOn_idx" ON "InvoicePlan"("active", "nextOn");
