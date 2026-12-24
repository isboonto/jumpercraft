// overloaded functions, default values, static variables, references, lambdas, function pointers
void pr(const char* s, int n = 1);
int area(int a) { return a * a; }
int area(int a, int b) { return a * b; }
void kind(int x) { Serial.println("int"); }
void kind(float x) { Serial.println("float"); }
void kind(const char* x) { Serial.println("text"); }
void f1() { static int n = 0; n++; Serial.print(n); }
void f2() { static int n = 2; n++; Serial.println(n); }
void add(int &x, int by) { x += by; }
int apply(int (*fn)(int), int x) { return fn(x); }
int triple(int x) { return x * 3; }
int n = 9;
void setup() {
  Serial.begin(9600);
  Serial.println(area(3)); Serial.println(area(3, 4));
  kind(1); kind(1.5f); kind("a");
  f1(); f2(); f1(); f2(); Serial.println(n);
  int v = 1; add(v, 4); Serial.println(v);
  pr("a"); pr("b", 2);
  int k = 0;
  auto g = [&k](int z) -> int { k = z; return z / 2.0; };
  Serial.println(g(7)); Serial.println(k);
  auto h = [=](int i) { int t = i * 2; return t + k; };
  k = 100; Serial.println(h(5));
  Serial.println(apply(triple, 5)); Serial.println(apply([](int x) { return x + 1; }, 5));
  int in = 3; Serial.println(in);
  Serial.println("#END");
}
void loop() {}
void pr(const char* s, int n) { Serial.print(s); Serial.println(n); }
