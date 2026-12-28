ALTER TABLE "AgentRun" ADD COLUMN "goalId" TEXT REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD COLUMN "goalIndex" INTEGER, ADD COLUMN "allowed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE UNIQUE INDEX "AgentRun_goalId_goalIndex_key" ON "AgentRun"("goalId","goalIndex");
