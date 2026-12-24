// #define with and without parameters, #if / #ifdef / #else, typedef and using
#define SQ(x) ((x) * (x))
#define MAXX(a, b) ((a) > (b) ? (a) : (b))
#define SHOW(...) Serial.println(__VA_ARGS__)
#define STR(x) #x
#define JOIN(a, b) a##b
#define SUM 1 + 2
#define DEBUG 0
#define USE_LCD
typedef uint8_t u8;
typedef int (*Fn)(int);
using small = uint8_t;
int val = 7, cnt = 0;
int nxt() { return ++cnt; }
#define NEXT nxt()
int twice(int x) { return x * 2; }
#if DEBUG
int mode = 1;
#else
int mode = 2;
#endif
#if 0
this is not C++
#endif
#ifdef USE_LCD
const char* screen = "lcd";
#else
const char* screen = "none";
#endif
#ifndef USE_OLED
int oled = 0;
#endif
void setup() {
  Serial.begin(9600);
  SHOW(SQ(3 + 1)); SHOW(MAXX(2, SQ(3))); SHOW(STR(abc)); SHOW(JOIN(va, l));
  SHOW(NEXT); SHOW(NEXT); SHOW(SUM * 3);
  u8 a = 255; a++; SHOW(a);
  Fn f = twice; SHOW(f(4));
  small z = (small)300; SHOW(z);
  SHOW(mode); SHOW(screen); SHOW(oled);
#if defined(__AVR__) && !defined(ESP32)
  SHOW("avr");
#elif defined(ESP32)
  SHOW("esp32");
#endif
  SHOW("#END");
}
void loop() {}
