char daysOfTheWeek[7][12] = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
const char keys[4][3] = {{'1', '2', '3'}, {'4', '5', '6'}, {'7', '8', '9'}, {'*', '0', '#'}};
String input = ""; const String PASS = "1234"; bool ok = false; long acc = 0; char op = 0;
String pad(int v) { return v < 10 ? "0" + String(v) : String(v); }
int hexv(char c) { if (c >= '0' && c <= '9') return c - '0'; c = toupper(c); return c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; }
void press(char k) { if (isDigit(k)) input += k; else if (k == '#') { Serial.println(input == PASS ? "open" : "wrong"); input = ""; } else if (k == '*') input.remove(input.length() - 1); }
long calc(String s) { long t = 0; char o = '+'; String n; for (unsigned int i = 0; i <= s.length(); i++) { char c = i < s.length() ? s.charAt(i) : '='; if (isDigit(c)) n += c; else { long v = n.toInt(); switch (o) { case '+': t += v; break; case '-': t -= v; break; case '*': t *= v; break; case '/': t = v ? t / v : 0; break; } o = c; n = ""; } } return t; }
void morse(const char *t) { static const char *code[] = {".-", "-...", "-.-.", "-..", "."}; for (; *t; t++) { if (*t >= 'a' && *t <= 'e') Serial.print(code[*t - 'a']); Serial.print(' '); } Serial.println(); }
void setup() { Serial.begin(9600); Serial.println(daysOfTheWeek[3]); Serial.println(keys[3][0]); for (char k : "12*234#") if (k) press(k); press('1'); press('#');
 Serial.println(pad(5) + ":" + pad(12)); Serial.println(hexv('f') * 16 + hexv('3')); Serial.println(hexv('x')); Serial.println(calc("12+30*2-4/5")); morse("abed");
 String csv = "t=23.5;h=60;x"; int p = 0; while (p < (int)csv.length()) { int e = csv.indexOf(';', p); if (e == -1) e = csv.length(); String tok = csv.substring(p, e); int q = tok.indexOf('='); if (q > 0) { Serial.print(tok.substring(0, q)); Serial.print("->"); Serial.println(tok.substring(q + 1).toFloat(), 1); } else Serial.println("bad " + tok); p = e + 1; }
 char line[] = "$GPS,12.5,N,,7*"; char *f = strtok(line + 1, ","); int n = 0; while (f != NULL) { Serial.print(n++); Serial.print(f); Serial.print(' '); f = strtok(NULL, ",*"); } Serial.println();
 int bin = 0; const char *bs = "10110"; while (*bs) bin = bin * 2 + (*bs++ - '0'); Serial.println(bin); String r = ""; for (int i = 5; i > 0; i--) r = String(i) + r; Serial.println(r); String rv; String src = "stressed"; for (int i = src.length() - 1; i >= 0; i--) rv += src[i]; Serial.println(rv); 
 char enc[8]; const char *m = "xyz"; int i; for (i = 0; m[i]; i++) enc[i] = (m[i] - 'a' + 3) % 26 + 'a'; enc[i] = '\0'; Serial.println(enc); int cnt[26] = {0}; for (char c : String("hello")) cnt[c - 'a']++; Serial.println(cnt['l' - 'a']); Serial.println("#END"); }
void loop() {}
