from django.urls import path

from . import views

urlpatterns = [
    path("health/", views.health),
    path("services/", views.ServiceListView.as_view()),
    path("hospitals/nearby/", views.NearbyHospitalsView.as_view()),
    path("hospitals/<int:pk>/", views.HospitalDetailView.as_view()),
]
