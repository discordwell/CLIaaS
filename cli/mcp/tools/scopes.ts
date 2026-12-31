/** MCP_ENABLED_TOOLS: only these of the tools beyond the default set may be used. Not set: all that are loaded. */

export function isToolEnabled(toolName: string): boolean {
  const only = process.env.MCP_ENABLED_TOOLS;
  return !only || only.split(',').map((t) => t.trim()).includes(toolName);
}

export function scopeGuard(toolName: string): { content: [{ type: 'text'; text: string }]; isError: true } | null {
  return isToolEnabled(toolName) ? null
    : { content: [{ type: 'text', text: `The tool ${toolName} is switched off here (MCP_ENABLED_TOOLS).` }], isError: true };
}
