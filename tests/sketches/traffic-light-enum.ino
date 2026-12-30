enum class Light : uint8_t { Red, Green, Yellow }; Light cur = Light::Red; const unsigned int DUR[] = {30, 20, 10}; unsigned long since; int changes = 0; enum { EVT_A = 1 << 0, EVT_B = 1 << 1, EVT_C = 1 << 2 }; uint8_t flags = 0;
void set(Light n) { cur = n; since = millis(); changes++; } const char *nameOf(Light l) { switch (l) { case Light::Red: return "R"; case Light::Green: return "G"; default: return "Y"; } }
int buf[8]; uint8_t head = 0, tail = 0; bool push(int v) { uint8_t n = (head + 1) & 7; if (n == tail) return false; buf[head] = v; head = n; return true; } int pop() { if (head == tail) return -1; int v = buf[tail]; tail = (tail + 1) % 8; return v; }

bool every(unsigned long &t, unsigned long ms) { if (millis() - t >= ms) { t += ms; return true; } return false; }
unsigned long tick = 0; int ticks = 0;
void setup() { Serial.begin(9600); for (int i = 0; i < 9; i++) Serial.print(push(i * i)); Serial.println(); Serial.println(pop() + pop() + pop()); Serial.println(push(99)); int s = 0, v; while ((v = pop()) != -1) s += v; Serial.println(s); flags |= EVT_A | EVT_C; if (flags & EVT_C) Serial.println("C"); flags &= ~EVT_A; Serial.println(flags); flags ^= EVT_B; Serial.println(flags, BIN); if (!(flags & EVT_A)) Serial.println("noA"); since = tick = millis(); }
void loop() { if (every(tick, 10)) ticks++; if (millis() - since >= DUR[(int)cur]) { set(static_cast<Light>(((int)cur + 1) % 3)); Serial.print(nameOf(cur)); } if (changes == 7) { Serial.println(); Serial.println(ticks >= 13 && ticks <= 15); Serial.println("#END"); for (;;) {} } }
