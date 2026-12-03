import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ChatInfoBar } from "../components/ChatInfoBar";

describe("ChatInfoBar", () => {
  const sessionStats = {
    totalCost: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    contextWindow: null,
  };
  it("only exposes forking when a callback is provided", () => {
    render(<ChatInfoBar sessionStats={sessionStats} />);
    expect(
      screen.queryByRole("button", { name: "Fork conversation" }),
    ).not.toBeInTheDocument();
  });

  it("forks on click and disables the action while busy", () => {
    const onForkSession = vi.fn();
    const { rerender } = render(
      <ChatInfoBar sessionStats={sessionStats} onForkSession={onForkSession} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fork conversation" }));
    expect(onForkSession).toHaveBeenCalledOnce();
    rerender(
      <ChatInfoBar
        sessionStats={sessionStats}
        onForkSession={onForkSession}
        forkDisabledReason="Wait for the current turn"
      />,
    );
    expect(
      screen.getByRole("button", { name: "Fork conversation" }),
    ).toBeDisabled();
    expect(screen.getByTitle("Wait for the current turn")).toBeInTheDocument();
    rerender(
      <ChatInfoBar
        sessionStats={sessionStats}
        onForkSession={onForkSession}
        isForkingSession
      />,
    );
    expect(
      screen.getByRole("button", { name: "Fork conversation" }),
    ).toBeDisabled();
    expect(screen.getByText("Forking...")).toBeInTheDocument();
  });

  it("opens the original conversation and handles a deleted parent", () => {
    const onOpen = vi.fn();
    const { rerender } = render(
      <ChatInfoBar
        sessionStats={sessionStats}
        forkedFrom={{ title: "Original", onOpen }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Forked from Original" }),
    );
    expect(onOpen).toHaveBeenCalledOnce();
    rerender(
      <ChatInfoBar
        sessionStats={sessionStats}
        forkedFrom={{ title: "Original" }}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Forked from Original" }),
    ).toBeDisabled();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the info bar", () => {
    render(
      <ChatInfoBar
        sessionStats={{
          totalCost: 2.34,
          totalInputTokens: 1000,
          totalOutputTokens: 250,
          contextWindow: 2500,
        }}
        homeDir="/Users/panik"
      />,
    );

    expect(screen.queryByLabelText("Session stats")).not.toBeInTheDocument();
  });

  it("does not render stats icon when session stats are empty", () => {
    render(
      <ChatInfoBar
        sessionStats={{
          totalCost: 0,
          totalInputTokens: 0,
          totalOutputTokens: 0,
          contextWindow: null,
        }}
        homeDir="/Users/panik"
      />,
    );

    expect(screen.queryByLabelText("Session stats")).not.toBeInTheDocument();
  });

  it("renders the tools badge when MCP servers exist without session tools", () => {
    render(
      <ChatInfoBar
        sessionStats={{
          totalCost: 0,
          totalInputTokens: 0,
          totalOutputTokens: 0,
          contextWindow: null,
        }}
        mcpServers={[
          {
            name: "github",
            status: "connected",
            tools: ["search_repos"],
          },
        ]}
      />,
    );

    expect(screen.getByTitle("View available tools")).toBeInTheDocument();
    expect(screen.getByText("1 tools")).toBeInTheDocument();
  });

  it("counts built-in tools and reports MCP servers with unknown catalogs", () => {
    render(
      <ChatInfoBar
        sessionStats={{
          totalCost: 0,
          totalInputTokens: 0,
          totalOutputTokens: 0,
          contextWindow: null,
        }}
        sessionTools={["bash", "read"]}
        mcpServers={[
          {
            name: "chrome-devtools",
            status: "connected",
            tools: [],
            toolListAvailable: false,
          },
        ]}
      />,
    );

    expect(screen.getByText("2 tools")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("View available tools"));
    expect(screen.getByText("Built-in tools")).toBeInTheDocument();
    expect(screen.getByText("1 MCP server · 2 built-in")).toBeInTheDocument();
    expect(
      screen.queryByText("No MCP servers connected"),
    ).not.toBeInTheDocument();
  });
});
