// Correct C++ that looks unusual
const char* const names[] = {"one", "two"};
const char * const title = "hi";
char const *other = "there";
int const limit = 4;
int window = 10, self = 2, document = 3;
int x = 3;
int twice(int eval) { return eval * 2; }
void
line()
{
  Serial.println("line");
}
int last(int v[], int n) { return *v + v[n - 1]; }
void setup
()
{
  Serial.begin(9600);
  Serial.println(names[1]);
  Serial.println(title);
  Serial.println(other);
  Serial.println(limit);
  Serial.println(window + self * document);
  Serial.println(twice(4));
  line();

  int a[] = {7, 8, 9};
  Serial.println(sizeof a / sizeof a[0]);
  Serial.println(sizeof(a) / sizeof(*a));
  Serial.println(*a);
  *a = 5;
  Serial.println(a[0] * *a);
  Serial.println(last(a, 3));
  char s[] = "hi";
  Serial.println(*s);

  x++;
  Serial.println(x);
  int x = 10;
  x += 5;
  Serial.println(x);
  Serial.println(x / 4);
  {
    float window = 2;
    Serial.println(window / 4);
  }
  after();
  Serial.println("#END");
}
void after() { Serial.println(x); }
void loop() {}
