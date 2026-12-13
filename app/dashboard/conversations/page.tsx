import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";

export const instant = false;

export default async function ConversationsPage() {
  await connection();
  const user = await getCurrentUser();
  if (!user) return null;
  const conversations = await prisma.conversation.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    include: {
      website: { select: { name: true } },
      messages: { orderBy: { createdAt: "asc" }, take: 2 },
    },
  });
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">CUSTOMER ACTIVITY</p>
          <h1>Conversations</h1>
          <p className="muted">
            Review recent visitor conversations across your websites.
          </p>
        </div>
      </header>
      <section className="panel">
        {conversations.length ? (
          <div className="conversation-list">
            {conversations.map((conversation) => (
              <article className="conversation" key={conversation.id}>
                <div className="conversation-head">
                  <strong>{conversation.website.name}</strong>
                  <small>{conversation.updatedAt.toLocaleString()}</small>
                </div>
                {conversation.messages.map((message) => (
                  <p key={message.id}>
                    <b>{message.role === "USER" ? "Visitor" : "Assistant"}:</b>{" "}
                    {message.content}
                  </p>
                ))}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty">
            <h3>No conversations yet</h3>
            <p>
              Visitor conversations will appear here once your assistant is
              live.
            </p>
          </div>
        )}
      </section>
    </>
  );
}
