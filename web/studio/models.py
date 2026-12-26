from django.db import models


class Run(models.Model):
    created = models.DateTimeField(auto_now_add=True)
    module = models.CharField(max_length=16)
    workload = models.TextField()
    config = models.JSONField()
    summary = models.JSONField()
    source = models.TextField(blank=True)
