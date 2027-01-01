# How fast does Jetto open?

On 31 December 2026, Jetto was ready to type in under a second on the Linux and Windows test machines. The test used a development build with a pretend agent. The times below are medians of five runs, with 5 or 5,000 tasks already saved.

| System | Open with 5 tasks | Open with 5,000 | Switch with 5 tasks | Switch with 5,000 |
| --- | ---: | ---: | ---: | ---: |
| Linux, virtual X11 display | 310 ms | 367 ms | 33 ms | 33 ms |
| Linux, Wayland | 414 ms | 471 ms | 37 ms | 42 ms |
| Windows Server 2025 | 417 ms | 594 ms | 45 ms | 63 ms |

The startup test types a character and waits for the message box to show it. It measures the app’s response before the agent starts work. Switching took longer than the 50 ms goal on Windows with the larger history.

With the keyboard focus elsewhere or the window in the tray, Jetto used less than 0.5% of one processor core on these machines. The [full measurements](../PARTS.md#light-and-fast) include memory for the window, engine and helpers. Each system counts memory differently.

Your results depend on hardware, saved chats, open tabs and running agents.

[Back to Jetto](../../README.md)
